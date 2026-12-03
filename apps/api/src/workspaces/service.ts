import { type Db, schema } from '@cap/db';
import type { recordAudit } from '../audit.js';

export type Audit = typeof recordAudit;

export function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return s || 'brand';
}

export function slugCandidate(base: string, n: number): string {
  if (n === 1) return base;
  const suffix = `-${n}`;
  // Truncating can leave a trailing hyphen; strip it so we never emit `abc--2`.
  return `${base.slice(0, 60 - suffix.length).replace(/-+$/, '')}${suffix}`;
}

const SLUG_CONSTRAINT = 'workspaces_slug_unique';

/** True only for a unique violation on the workspaces slug index. */
function isSlugCollision(err: unknown): boolean {
  let e: unknown = err;
  while (e && typeof e === 'object') {
    const {
      code,
      constraint_name: name,
      constraint,
    } = e as {
      code?: string;
      constraint_name?: string;
      constraint?: string;
    };
    if (code === '23505') return (name ?? constraint) === SLUG_CONSTRAINT;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

const MAX_SLUG_ATTEMPTS = 20;

/** Creates a workspace with a unique slug; the unique index arbitrates races, we retry on 23505. */
export async function createWorkspace(db: Db, audit: Audit, actorId: string, name: string) {
  const base = slugify(name);
  const taken = new Set(
    (await db.select({ slug: schema.workspaces.slug }).from(schema.workspaces)).map((r) => r.slug),
  );
  let attempts = 0;
  for (let n = 1; ; n++) {
    const slug = slugCandidate(base, n);
    if (taken.has(slug)) continue;
    if (++attempts > MAX_SLUG_ATTEMPTS) throw new Error('could not find a free workspace slug');
    try {
      return await db.transaction(async (tx) => {
        const [ws] = await tx.insert(schema.workspaces).values({ name, slug }).returning();
        if (!ws) throw new Error('insert returned no row');
        await audit(tx, {
          actorId,
          workspaceId: ws.id,
          action: 'workspace.create',
          targetType: 'workspace',
          targetId: ws.id,
          detail: { name, slug },
        });
        return ws;
      });
    } catch (err) {
      if (!isSlugCollision(err)) throw err;
      taken.add(slug);
    }
  }
}
