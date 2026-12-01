import { AcceptInviteBody, can, InviteBody } from '@cap/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { recordAudit } from '../audit.js';
import { hashPassword } from '../auth/password.js';
import {
  createSession,
  newSessionCookieOptions,
  resolveSession,
  SESSION_COOKIE,
} from '../auth/sessions.js';
import { safeError } from '../plugins/errors.js';
import { forbidden, notFound, requireWorkspace, type WorkspaceRow } from '../workspaces/guard.js';
import {
  AlreadyMemberError,
  acceptInvite,
  createInvite,
  InviteExpiredError,
  LoginRequiredError,
  ProfileRequiredError,
  previewInvite,
} from './service.js';

const Params = z.object({ slug: z.string() });
const TokenParams = z.object({ token: z.string().min(1).max(200) });
const OwnerInviteBody = InviteBody.pick({ email: true });
// Name and password matter only when the invite creates a new account; the service
// refuses to proceed without them in that case. Each, when present, keeps its full rules.
const AcceptBody = AcceptInviteBody.partial();

const expired = (reply: FastifyReply) =>
  reply.status(410).send({
    error: {
      code: 'invite_expired',
      message: 'This invite link has expired or was already used',
    },
  });

const conflict = (reply: FastifyReply, code: string, message: string) =>
  reply.status(409).send({ error: { code, message } });

export async function inviteRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const audit = () => app.deps.audit ?? recordAudit;
  const now = () => (app.deps.now ?? (() => new Date()))();
  const linkFor = (token: string) => `${app.deps.env.APP_URL.replace(/\/+$/, '')}/invite/${token}`;

  /** Enqueues after the invite is committed; a queue outage must not undo a stored invite. */
  async function sendEmail(
    req: { log: FastifyInstance['log'] },
    job: Parameters<typeof app.deps.queue.enqueue>[0],
  ): Promise<boolean> {
    try {
      await app.deps.queue.enqueue(job);
      return true;
    } catch (err) {
      // safeError: a Redis error can carry the command's arguments, and the job holds the link.
      req.log.error({ err: safeError(err) }, 'could not enqueue invite email');
      return false;
    }
  }

  r.post(
    '/workspaces/:slug/invites',
    {
      schema: { params: Params, body: InviteBody },
      preHandler: [app.requireUser, requireWorkspace('team.manage')],
    },
    async (req, reply) => {
      const user = req.user;
      if (!user) return notFound(reply);
      const ws = req.workspace as WorkspaceRow;
      try {
        const { token, expiresAt } = await createInvite(app.db, audit(), {
          actorId: user.id,
          workspace: { id: ws.id, name: ws.name },
          role: req.body.role,
          email: req.body.email,
          now: now(),
        });
        const emailQueued = await sendEmail(req, {
          kind: 'invite',
          to: req.body.email,
          inviterName: user.name ?? user.email,
          workspaceName: ws.name,
          link: linkFor(token),
        });
        return reply
          .status(201)
          .send({ email: req.body.email, role: req.body.role, expiresAt, emailQueued });
      } catch (err) {
        if (err instanceof AlreadyMemberError)
          return conflict(reply, 'already_member', err.message);
        throw err;
      }
    },
  );

  r.post(
    '/invites/owner',
    { schema: { body: OwnerInviteBody }, preHandler: app.requireUser },
    async (req, reply) => {
      const user = req.user;
      if (!user || !can({ isOwner: user.isOwner, role: null }, 'workspace.create')) {
        return forbidden(reply);
      }
      try {
        const { token, expiresAt } = await createInvite(app.db, audit(), {
          actorId: user.id,
          workspace: null,
          role: null,
          email: req.body.email,
          now: now(),
        });
        const emailQueued = await sendEmail(req, {
          kind: 'invite',
          to: req.body.email,
          inviterName: user.name ?? user.email,
          workspaceName: null,
          link: linkFor(token),
        });
        return reply.status(201).send({ email: req.body.email, expiresAt, emailQueued });
      } catch (err) {
        if (err instanceof AlreadyMemberError)
          return conflict(reply, 'already_member', err.message);
        throw err;
      }
    },
  );

  r.get(
    '/invites/:token',
    {
      schema: { params: TokenParams },
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '15 minutes',
          keyGenerator: (req: { ip: string }) => `invite|${req.ip}`,
        },
      },
    },
    async (req, reply) => {
      const found = await previewInvite(app.db, req.params.token, now());
      if (!found) return expired(reply);
      return { email: found.email, workspaceName: found.workspaceName, role: found.role };
    },
  );

  r.post(
    '/invites/:token/accept',
    {
      schema: { params: TokenParams, body: AcceptBody },
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '15 minutes',
          keyGenerator: (req: { ip: string }) => `invite|${req.ip}`,
        },
      },
    },
    async (req, reply) => {
      const sessionToken = req.cookies[SESSION_COOKIE];
      const session = sessionToken ? await resolveSession(app.db, sessionToken, now()) : null;
      // Argon2 is expensive and this route is anonymous: confirm the link is live first.
      if (!(await previewInvite(app.db, req.params.token, now()))) return expired(reply);
      const { name, password } = req.body ?? {};
      const passwordHash = password ? await hashPassword(password) : undefined;
      try {
        const result = await acceptInvite(app.db, audit(), {
          token: req.params.token,
          now: now(),
          sessionUserId: session?.user.id ?? null,
          name,
          passwordHash,
        });
        if (result.isNewUser) {
          const created = await createSession(app.db, result.userId, now());
          reply.setCookie(
            SESSION_COOKIE,
            created.token,
            newSessionCookieOptions(app.deps.env.NODE_ENV === 'production'),
          );
        }
        return {
          email: result.email,
          workspaceSlug: result.workspaceSlug,
          isOwner: result.isOwner,
        };
      } catch (err) {
        if (err instanceof InviteExpiredError) return expired(reply);
        if (err instanceof LoginRequiredError)
          return conflict(reply, 'login_required', err.message);
        if (err instanceof AlreadyMemberError)
          return conflict(reply, 'already_member', err.message);
        if (err instanceof ProfileRequiredError) {
          return reply.status(400).send({
            error: {
              code: 'invalid_request',
              message: 'Please enter your name and a password of at least 10 characters.',
            },
          });
        }
        throw err;
      }
    },
  );
}
