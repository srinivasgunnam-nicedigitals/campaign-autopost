import { and, asc, eq, schema } from '@cap/db';
import { BrandProfileBody, CampaignBody } from '@cap/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { recordAudit } from '../audit.js';
import { notFound, requireWorkspace, type WorkspaceRow } from '../workspaces/guard.js';

const Params = z.object({ slug: z.string() });
const CampaignParams = Params.extend({ id: z.uuid() });

const campaignView = (c: typeof schema.campaigns.$inferSelect) => ({
  id: c.id,
  name: c.name,
  goal: c.goal,
  offer: c.offer,
  audience: c.audience,
  cta: c.cta,
  link: c.link,
  hashtags: c.hashtags,
});

/** Brand voice and campaigns: what the AI is told about a brand. */
export async function brandRoutes(app: FastifyInstance): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const audit = () => app.deps.audit ?? recordAudit;
  const ws = (req: FastifyRequest) => req.workspace as WorkspaceRow;
  const member = [app.requireUser, requireWorkspace()];
  const admin = [app.requireUser, requireWorkspace('brand.settings')];
  const creator = [app.requireUser, requireWorkspace('post.create')];

  r.get(
    '/workspaces/:slug/brand-profile',
    { schema: { params: Params }, preHandler: member },
    async (req) => {
      const [p] = await app.db
        .select()
        .from(schema.brandProfiles)
        .where(eq(schema.brandProfiles.workspaceId, ws(req).id));
      return {
        voice: p?.voice ?? '',
        bannedWords: p?.bannedWords ?? [],
        brandHashtags: p?.brandHashtags ?? [],
        bestPosts: p?.bestPosts ?? [],
      };
    },
  );

  r.put(
    '/workspaces/:slug/brand-profile',
    { schema: { params: Params, body: BrandProfileBody }, preHandler: admin },
    async (req) => {
      const workspaceId = ws(req).id;
      await app.db.transaction(async (tx) => {
        await tx
          .insert(schema.brandProfiles)
          .values({ ...req.body, workspaceId })
          .onConflictDoUpdate({
            target: schema.brandProfiles.workspaceId,
            set: { ...req.body, updatedAt: new Date() },
          });
        await audit()(tx, {
          actorId: req.user?.id ?? null,
          workspaceId,
          action: 'brand.profile',
          targetType: 'workspace',
          targetId: workspaceId,
        });
      });
      return req.body;
    },
  );

  r.get(
    '/workspaces/:slug/campaigns',
    { schema: { params: Params }, preHandler: member },
    async (req) => {
      const rows = await app.db
        .select()
        .from(schema.campaigns)
        .where(eq(schema.campaigns.workspaceId, ws(req).id))
        .orderBy(asc(schema.campaigns.name));
      return rows.map(campaignView);
    },
  );

  // Creators add campaigns too: a campaign is only a brief, and a post needs one to be useful.
  r.post(
    '/workspaces/:slug/campaigns',
    { schema: { params: Params, body: CampaignBody }, preHandler: creator },
    async (req, reply) => {
      const [row] = await app.db
        .insert(schema.campaigns)
        .values({ ...req.body, workspaceId: ws(req).id })
        .returning();
      if (!row) throw new Error('campaign insert returned nothing');
      return reply.status(201).send(campaignView(row));
    },
  );

  r.patch(
    '/workspaces/:slug/campaigns/:id',
    { schema: { params: CampaignParams, body: CampaignBody }, preHandler: creator },
    async (req, reply) => {
      const [row] = await app.db
        .update(schema.campaigns)
        .set(req.body)
        .where(
          and(eq(schema.campaigns.id, req.params.id), eq(schema.campaigns.workspaceId, ws(req).id)),
        )
        .returning();
      return row ? campaignView(row) : notFound(reply);
    },
  );
}
