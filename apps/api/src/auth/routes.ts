import { and, eq, isNull, schema, sql } from '@cap/db';
import { LoginBody, type Me } from '@cap/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { hashPassword, verifyPassword } from './password.js';
import {
  createSession,
  deleteSession,
  newSessionCookieOptions,
  SESSION_COOKIE,
  type SessionUser,
  sessionCookieOptions,
} from './sessions.js';

const WRONG = 'Email or password is wrong';

// Verified against when the email is unknown, so a miss costs the same time as a hit.
const dummyHash = hashPassword('not-a-real-password');

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const now = () => (app.deps.now ?? (() => new Date()))();
  const secure = app.deps.env.NODE_ENV === 'production';
  const cookieOpts = sessionCookieOptions(secure);

  const unauthorized = (reply: FastifyReply) =>
    reply.status(401).send({ error: { code: 'invalid_credentials', message: WRONG } });

  async function buildMe(user: SessionUser): Promise<Me> {
    const rows = await app.db
      .select({
        id: schema.workspaces.id,
        name: schema.workspaces.name,
        slug: schema.workspaces.slug,
        role: schema.workspaceMembers.role,
      })
      .from(schema.workspaces)
      .leftJoin(
        schema.workspaceMembers,
        and(
          eq(schema.workspaceMembers.workspaceId, schema.workspaces.id),
          eq(schema.workspaceMembers.userId, user.id),
        ),
      )
      .where(isNull(schema.workspaces.archivedAt))
      .orderBy(schema.workspaces.name);
    // An Owner sees every workspace (role null when not a member); anyone else only their own.
    const visible = user.isOwner ? rows : rows.filter((m) => m.role !== null);
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      isOwner: user.isOwner,
      workspaces: visible.map((m) => ({ ...m, role: m.role as Me['workspaces'][number]['role'] })),
    };
  }

  // A separate limiter instance: the plugin runs only one route-level limit per request.
  const ipLimit = app.createRateLimit({
    max: 50,
    timeWindow: 15 * 60 * 1000,
    keyGenerator: (req: { ip: string }) => `ip|${req.ip}`,
  });
  const tooMany = () =>
    Object.assign(new Error('Too many attempts. Try again in a few minutes.'), {
      statusCode: 429,
      code: 'RATE_LIMITED',
    });

  r.post(
    '/auth/login',
    {
      schema: { body: LoginBody },
      // Looser per-IP cap across all emails, on top of the per-IP + email limit below.
      preHandler: async (req) => {
        const result = await ipLimit(req);
        if (!result.isAllowed && result.isExceeded) throw tooMany();
      },
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '15 minutes',
          // Runs after body parsing so the key can include the (normalised) email.
          hook: 'preHandler',
          keyGenerator: (req: { ip: string; body?: unknown }) =>
            `${req.ip}|${String((req.body as { email?: string } | undefined)?.email ?? '').toLowerCase()}`,
        },
      },
    },
    async (req, reply) => {
      const { email, password } = req.body;
      const [user] = await app.db
        .select()
        .from(schema.users)
        .where(sql`lower(${schema.users.email}) = ${email}`);
      let ok = false;
      if (user?.passwordHash) ok = await verifyPassword(user.passwordHash, password);
      else await verifyPassword(await dummyHash, password);
      if (!user || !ok || user.disabledAt) return unauthorized(reply);

      const { token } = await createSession(app.db, user.id, now());
      reply.setCookie(SESSION_COOKIE, token, newSessionCookieOptions(secure));
      return buildMe(user);
    },
  );

  r.post('/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await deleteSession(app.db, token);
    reply.clearCookie(SESSION_COOKIE, cookieOpts);
    return { ok: true };
  });

  r.get('/me', { preHandler: app.requireUser }, async (req) => buildMe(req.user as SessionUser));
}
