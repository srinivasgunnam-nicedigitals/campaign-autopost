import { AcceptInviteBody } from '@cap/shared';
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
import {
  AlreadyMemberError,
  acceptInvite,
  InviteExpiredError,
  LoginRequiredError,
  ProfileRequiredError,
  previewInvite,
} from './service.js';

const TokenParams = z.object({ token: z.string().min(1).max(200) });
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

// Invites are created by the People routes (and owner:create); these two accept them.
export async function inviteRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const audit = () => app.deps.audit ?? recordAudit;
  const now = () => (app.deps.now ?? (() => new Date()))();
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
      return found;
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
