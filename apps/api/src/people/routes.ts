import { AccessBody, InvitePersonBody } from '@cap/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { recordAudit } from '../audit.js';
import { safeError } from '../plugins/errors.js';
import { notFound, requireOwner } from '../workspaces/guard.js';
import {
  cancelInvite,
  invitePerson,
  listPeople,
  MissingError,
  OwnerAccessError,
  resendInvite,
  setAccess,
} from './service.js';

const IdParams = z.object({ id: z.uuid() });
const UserParams = z.object({ userId: z.uuid() });

/** Who may use the product and which brands they get. The Owner only, every route. */
export async function peopleRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const audit = () => app.deps.audit ?? recordAudit;
  const now = () => (app.deps.now ?? (() => new Date()))();
  const owner = [app.requireUser, requireOwner];

  /** Enqueued after the invite is committed; a queue outage must not undo a stored invite. */
  async function sendInvite(
    req: FastifyRequest,
    to: string,
    token: string,
    brandNames: string[],
  ): Promise<boolean> {
    try {
      await app.deps.queue.enqueue({
        kind: 'invite',
        to,
        inviterName: req.user?.name ?? req.user?.email ?? '',
        workspaceName: brandNames.join(', '),
        link: `${app.deps.env.APP_URL.replace(/\/+$/, '')}/invite/${token}`,
      });
      return true;
    } catch (err) {
      // safeError: a Redis error can carry the command's arguments, and the job holds the link.
      req.log.error({ err: safeError(err) }, 'could not enqueue invite email');
      return false;
    }
  }

  const refuse = (reply: FastifyReply, err: unknown) => {
    if (err instanceof MissingError) return notFound(reply);
    if (err instanceof OwnerAccessError) {
      return reply.status(409).send({
        error: {
          code: 'already_owner',
          message: 'That person is an Owner and already has every brand.',
        },
      });
    }
    throw err;
  };
  const actorId = (req: FastifyRequest) => req.user?.id as string;

  r.get('/people', { preHandler: owner }, () => listPeople(app.db, now()));

  r.post(
    '/people/invites',
    { schema: { body: InvitePersonBody }, preHandler: owner },
    async (req, reply) => {
      const { email, brands } = req.body;
      try {
        const done = await invitePerson(app.db, audit(), {
          actorId: actorId(req),
          email,
          brands,
          now: now(),
        });
        if (done.result === 'added') return { result: 'added', email };
        const emailQueued = await sendInvite(req, email, done.token, done.brandNames);
        return reply.status(201).send({ result: 'invited', email, emailQueued });
      } catch (err) {
        return refuse(reply, err);
      }
    },
  );

  r.put(
    '/people/:userId/access',
    { schema: { params: UserParams, body: AccessBody }, preHandler: owner },
    async (req, reply) => {
      try {
        await setAccess(app.db, audit(), {
          actorId: actorId(req),
          userId: req.params.userId,
          brands: req.body.brands,
        });
        return { ok: true };
      } catch (err) {
        return refuse(reply, err);
      }
    },
  );

  r.post(
    '/people/invites/:id/resend',
    { schema: { params: IdParams }, preHandler: owner },
    async (req, reply) => {
      try {
        const again = await resendInvite(app.db, audit(), {
          actorId: actorId(req),
          inviteId: req.params.id,
          now: now(),
        });
        const emailQueued = await sendInvite(req, again.email, again.token, again.brandNames);
        return { emailQueued };
      } catch (err) {
        return refuse(reply, err);
      }
    },
  );

  r.delete(
    '/people/invites/:id',
    { schema: { params: IdParams }, preHandler: owner },
    async (req, reply) => {
      try {
        await cancelInvite(app.db, audit(), {
          actorId: actorId(req),
          inviteId: req.params.id,
          now: now(),
        });
        return { ok: true };
      } catch (err) {
        return refuse(reply, err);
      }
    },
  );
}
