import { eq, inArray, schema } from '@cap/db';
import { can } from '@cap/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { recordAudit } from '../audit.js';
import { decryptToken, TokenKeyError } from '../crypto/tokens.js';
import { forbidden, requireWorkspace, type WorkspaceRow } from '../workspaces/guard.js';
import { CHECK_MESSAGES, checkWorkspace } from './check.js';
import { connectedAt, getConnection, saveConnection } from './connection.js';
import { type Asset, discoverAssets } from './discover.js';
import { GraphError } from './graph.js';

const Params = z.object({ slug: z.string() });
const ConnectionBody = z.object({
  token: z.string().trim().min(1).max(2000),
  label: z.string().trim().min(1).max(100),
});
const AssignBody = z.object({ externalIds: z.array(z.string().min(1).max(100)).max(50) });

const fail = (reply: FastifyReply, status: number, code: string, message: string) =>
  reply.status(status).send({ error: { code, message } });

const notConnected = (reply: FastifyReply) =>
  fail(reply, 409, 'not_connected', 'Connect Meta first');

/** Discovery failed: a stored key we cannot read, or Meta said no. Never forwards Meta's text. */
function discoveryFailed(reply: FastifyReply, err: unknown) {
  if (err instanceof TokenKeyError) {
    return fail(reply, 409, 'reconnect_required', CHECK_MESSAGES.unreadableKey);
  }
  if (err instanceof GraphError) return fail(reply, 502, 'meta_error', CHECK_MESSAGES[err.kind]);
  throw err;
}

class AccountTakenError extends Error {
  constructor(readonly brandName: string) {
    super(`That account is already connected to ${brandName}`);
  }
}

const isUniqueViolation = (err: unknown): boolean => {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
};

export async function metaRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const audit = () => app.deps.audit ?? recordAudit;
  const now = () => (app.deps.now ?? (() => new Date()))();
  const encKey = () => app.deps.env.TOKEN_ENC_KEY;

  const requireOwner = async (req: FastifyRequest, reply: FastifyReply) => {
    const user = req.user;
    if (!user || !can({ isOwner: user.isOwner, role: null }, 'accounts.connect')) {
      return forbidden(reply);
    }
  };

  /** Runs discovery with the stored connection; replies and returns null on any failure. */
  async function discover(
    req: FastifyRequest,
    reply: FastifyReply,
  ): Promise<{ connectionId: string; assets: Asset[] } | null> {
    const conn = await getConnection(app.db);
    if (!conn) {
      notConnected(reply);
      return null;
    }
    try {
      const token = decryptToken(conn.tokenEnc, encKey());
      const assets = await discoverAssets(app.deps.graph, token, conn.businessId);
      return { connectionId: conn.id, assets };
    } catch (err) {
      req.log.warn(
        { kind: err instanceof GraphError ? err.kind : (err as Error)?.name },
        'meta discovery failed',
      );
      discoveryFailed(reply, err);
      return null;
    }
  }

  r.put(
    '/meta/connection',
    { schema: { body: ConnectionBody }, preHandler: [app.requireUser, requireOwner] },
    async (req, reply) => {
      const user = req.user;
      if (!user) return forbidden(reply);
      const { token, label } = req.body;
      try {
        await app.deps.graph.get('me', token, { fields: 'id,name' });
      } catch (err) {
        if (!(err instanceof GraphError)) throw err;
        req.log.info({ kind: err.kind, code: err.code }, 'meta token rejected');
        return fail(reply, 400, 'invalid_access_key', "That access key didn't work");
      }
      await saveConnection(app.db, audit(), {
        actorId: user.id,
        token,
        label,
        businessId: app.deps.env.META_BUSINESS_ID,
        encKey: encKey(),
      });
      return { label, connectedAt: now().toISOString() };
    },
  );

  // Status only: the key, encrypted or not, never leaves the server.
  r.get('/meta/connection', { preHandler: [app.requireUser, requireOwner] }, async () => {
    const conn = await getConnection(app.db);
    if (!conn) return { connected: false };
    const at = await connectedAt(app.db, conn);
    return { connected: true, label: conn.label, connectedAt: at.toISOString() };
  });

  r.get('/meta/assets', { preHandler: [app.requireUser, requireOwner] }, async (req, reply) => {
    const found = await discover(req, reply);
    if (!found) return reply;
    const assigned = await app.db
      .select({
        platform: schema.workspaceAccounts.platform,
        externalId: schema.workspaceAccounts.externalId,
        slug: schema.workspaces.slug,
        name: schema.workspaces.name,
      })
      .from(schema.workspaceAccounts)
      .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.workspaceAccounts.workspaceId));
    const where = new Map(
      assigned.map((a) => [`${a.platform}|${a.externalId}`, { slug: a.slug, name: a.name }]),
    );
    // Only these four fields leave; discovery holds no token anyway.
    return found.assets.map((a) => ({
      platform: a.platform,
      externalId: a.externalId,
      displayName: a.displayName,
      assignedWorkspace: where.get(`${a.platform}|${a.externalId}`) ?? null,
    }));
  });

  r.put(
    '/workspaces/:slug/accounts',
    {
      schema: { params: Params, body: AssignBody },
      preHandler: [app.requireUser, requireWorkspace('accounts.connect')],
    },
    async (req, reply) => {
      const user = req.user;
      if (!user) return forbidden(reply);
      const ws = req.workspace as WorkspaceRow;
      const wanted = [...new Set(req.body.externalIds)];

      // Names and Page links come from Meta, never from the request.
      const found = await discover(req, reply);
      if (!found) return reply;
      const chosen: Asset[] = [];
      for (const id of wanted) {
        const matches = found.assets.filter((a) => a.externalId === id);
        if (matches.length === 0) {
          return fail(
            reply,
            400,
            'unknown_account',
            "One of those accounts isn't available through our Meta connection",
          );
        }
        chosen.push(...matches);
      }
      // Posting to a Page or its Instagram account needs the Page's own token. A Page Meta hands
      // no token for would only fail its check, so refuse it here with the reason.
      const locked = chosen.find((a) => a.platform !== 'whatsapp' && !a.pageAccess);
      if (locked) {
        return fail(
          reply,
          400,
          'no_page_access',
          `Meta hasn't given us permission to post to ${locked.displayName} yet. The Owner needs to add it to our Business portfolio.`,
        );
      }
      const keyOf = (a: { platform: string; externalId: string }) =>
        `${a.platform}|${a.externalId}`;
      const chosenKeys = new Set(chosen.map(keyOf));

      try {
        await app.db.transaction(async (tx) => {
          if (wanted.length > 0) {
            const holders = await tx
              .select({
                platform: schema.workspaceAccounts.platform,
                externalId: schema.workspaceAccounts.externalId,
                workspaceId: schema.workspaceAccounts.workspaceId,
                brandName: schema.workspaces.name,
              })
              .from(schema.workspaceAccounts)
              .innerJoin(
                schema.workspaces,
                eq(schema.workspaces.id, schema.workspaceAccounts.workspaceId),
              )
              .where(inArray(schema.workspaceAccounts.externalId, wanted));
            const taken = holders.find((h) => h.workspaceId !== ws.id && chosenKeys.has(keyOf(h)));
            if (taken) throw new AccountTakenError(taken.brandName);
          }

          const current = await tx
            .select()
            .from(schema.workspaceAccounts)
            .where(eq(schema.workspaceAccounts.workspaceId, ws.id));
          const currentByKey = new Map(current.map((c) => [keyOf(c), c]));
          const removed = current.filter((c) => !chosenKeys.has(keyOf(c)));
          if (removed.length > 0) {
            await tx.delete(schema.workspaceAccounts).where(
              inArray(
                schema.workspaceAccounts.id,
                removed.map((c) => c.id),
              ),
            );
          }
          const added: string[] = [];
          for (const a of chosen) {
            const values = {
              displayName: a.displayName,
              linkedPageId: a.platform === 'instagram' ? a.linkedPageId : null,
              connectionId: found.connectionId,
            };
            const existing = currentByKey.get(keyOf(a));
            if (existing) {
              // Refresh the stored name and linked Page: either may have changed on Meta.
              await tx
                .update(schema.workspaceAccounts)
                .set(values)
                .where(eq(schema.workspaceAccounts.id, existing.id));
            } else {
              await tx.insert(schema.workspaceAccounts).values({
                workspaceId: ws.id,
                platform: a.platform,
                externalId: a.externalId,
                ...values,
              });
              added.push(keyOf(a));
            }
          }
          await audit()(tx, {
            actorId: user.id,
            workspaceId: ws.id,
            action: 'accounts.assign',
            targetType: 'workspace',
            targetId: ws.id,
            detail: { accounts: [...chosenKeys], added, removed: removed.map(keyOf) },
          });
        });
      } catch (err) {
        if (err instanceof AccountTakenError) {
          return fail(reply, 409, 'account_taken', err.message);
        }
        // Another brand claimed one of these between our check and our insert.
        if (isUniqueViolation(err)) {
          return fail(
            reply,
            409,
            'account_taken',
            'That account is already connected to another brand',
          );
        }
        throw err;
      }
      return chosen.map((a) => ({
        platform: a.platform,
        externalId: a.externalId,
        displayName: a.displayName,
      }));
    },
  );

  r.get(
    '/workspaces/:slug/accounts',
    {
      schema: { params: Params },
      preHandler: [app.requireUser, requireWorkspace('brand.settings')],
    },
    async (req) => {
      const ws = req.workspace as WorkspaceRow;
      return app.db
        .select({
          platform: schema.workspaceAccounts.platform,
          externalId: schema.workspaceAccounts.externalId,
          displayName: schema.workspaceAccounts.displayName,
        })
        .from(schema.workspaceAccounts)
        .where(eq(schema.workspaceAccounts.workspaceId, ws.id))
        .orderBy(schema.workspaceAccounts.platform, schema.workspaceAccounts.displayName);
    },
  );

  r.post(
    '/workspaces/:slug/accounts/check',
    {
      schema: { params: Params },
      preHandler: [app.requireUser, requireWorkspace('brand.settings')],
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 hour',
          // Appended after the guards, so only members spend a brand's budget.
          hook: 'preHandler',
          keyGenerator: (req: FastifyRequest) =>
            `account-check|${req.workspace?.id ?? (req.params as { slug?: string }).slug}`,
        },
      },
    },
    async (req) => {
      const ws = req.workspace as WorkspaceRow;
      return checkWorkspace(
        {
          db: app.db,
          graph: app.deps.graph,
          storage: app.deps.storage,
          env: app.deps.env,
          now: app.deps.now,
          log: req.log,
        },
        ws.id,
      );
    },
  );
}
