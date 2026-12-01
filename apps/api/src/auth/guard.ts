import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  resolveSession,
  SESSION_COOKIE,
  type SessionUser,
  sessionCookieOptions,
} from './sessions.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
  }
  interface FastifyInstance {
    requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export function guardPlugin(app: FastifyInstance): void {
  app.decorateRequest('user', null);
  app.decorateRequest('workspace', null);
  app.decorateRequest('role', null);
  app.decorate('requireUser', async (req: FastifyRequest, reply: FastifyReply) => {
    const token = req.cookies[SESSION_COOKIE];
    const session = token
      ? await resolveSession(app.db, token, (app.deps.now ?? (() => new Date()))())
      : null;
    if (!session) {
      return reply
        .status(401)
        .send({ error: { code: 'unauthenticated', message: 'Please sign in to continue.' } });
    }
    // The cookie carries its own expiry, so a slid session must be re-issued to the browser.
    if (session.refreshed && token) {
      reply.setCookie(SESSION_COOKIE, token, {
        ...sessionCookieOptions(app.deps.env.NODE_ENV === 'production'),
        expires: session.expiresAt,
      });
    }
    req.user = session.user;
  });
}
