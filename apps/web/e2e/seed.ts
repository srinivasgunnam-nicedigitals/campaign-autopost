import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDb, eq, inArray, schema } from '@cap/db';
import type { Role } from '@cap/shared';
// The API's hashPassword is a bare `hash()` with @node-rs/argon2's defaults (Argon2id); calling
// the same function here gives a hash the API's verify accepts.
import { hash } from '@node-rs/argon2';

// Seeds the local dev database directly: the API deliberately has no seeding endpoint.
const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));

function databaseUrl(): string {
  if (!process.env.DATABASE_URL) process.loadEnvFile(envFile);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set in the root .env');
  return url;
}

export interface SeededBrand {
  name: string;
  slug: string;
}

export interface SeededUser {
  id: string;
  email: string;
  password: string;
  member: SeededBrand[];
  other: SeededBrand[];
}

/**
 * A non-Owner user who belongs to `memberOf` new brands, plus `notMemberOf` new brands they do
 * not belong to. Names and slugs carry a random suffix so runs never collide; brand names sort
 * in creation order, matching /api/me's order by name.
 */
export async function seedUser(memberOf: number, notMemberOf: number): Promise<SeededUser> {
  const id = randomBytes(5).toString('hex');
  const email = `e2e-shell-${id}@example.com`;
  const password = `pw-${randomBytes(8).toString('hex')}`;
  const letters = 'ABCDEFGH';
  const brands = Array.from({ length: memberOf + notMemberOf }, (_, i) => ({
    name: `E2E ${id} Brand ${letters[i]}`,
    slug: `e2e-${id}-brand-${letters[i]?.toLowerCase()}`,
  }));

  const db = createDb(databaseUrl());
  let userId = '';
  try {
    await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(schema.users)
        .values({ email, name: 'E2E Shell', passwordHash: await hash(password) })
        .returning({ id: schema.users.id });
      if (!user) throw new Error('user insert returned no row');
      userId = user.id;
      const rows = await tx
        .insert(schema.workspaces)
        .values(brands)
        .returning({ id: schema.workspaces.id, slug: schema.workspaces.slug });
      // Match by slug, not position: RETURNING order is not something to lean on.
      const memberSlugs = new Set(brands.slice(0, memberOf).map((b) => b.slug));
      const memberRows = rows.filter((w) => memberSlugs.has(w.slug));
      if (memberRows.length > 0) {
        await tx
          .insert(schema.workspaceMembers)
          .values(memberRows.map((w) => ({ workspaceId: w.id, userId: user.id, role: 'creator' })));
      }
    });
  } finally {
    await db.$client.end();
  }
  return {
    id: userId,
    email,
    password,
    member: brands.slice(0, memberOf),
    other: brands.slice(memberOf),
  };
}

/** Inserts a user (an Owner when `isOwner`) with a random address and password. */
async function insertUser(
  db: ReturnType<typeof createDb>,
  label: string,
  isOwner: boolean,
): Promise<Omit<SeededUser, 'member' | 'other'>> {
  const id = randomBytes(5).toString('hex');
  const email = `e2e-${label}-${id}@example.com`;
  const password = `pw-${randomBytes(8).toString('hex')}`;
  const [user] = await db
    .insert(schema.users)
    .values({ email, name: `E2E ${label} ${id}`, passwordHash: await hash(password), isOwner })
    .returning({ id: schema.users.id });
  if (!user) throw new Error('user insert returned no row');
  return { id: user.id, email, password };
}

/** An Owner with no brand of their own (an Owner sees every brand anyway). */
export async function seedOwner(): Promise<SeededUser> {
  const db = createDb(databaseUrl());
  try {
    return { ...(await insertUser(db, 'owner', true)), member: [], other: [] };
  } finally {
    await db.$client.end();
  }
}

/** A new user with `role` in an existing brand (one a spec created through the UI, say). */
export async function seedMember(brand: SeededBrand, role: Role): Promise<SeededUser> {
  const db = createDb(databaseUrl());
  try {
    const [ws] = await db
      .select({ id: schema.workspaces.id })
      .from(schema.workspaces)
      .where(eq(schema.workspaces.slug, brand.slug));
    if (!ws) throw new Error(`no brand with slug ${brand.slug}`);
    const user = await insertUser(db, role, false);
    await db.insert(schema.workspaceMembers).values({ workspaceId: ws.id, userId: user.id, role });
    return { ...user, member: [brand], other: [] };
  } finally {
    await db.$client.end();
  }
}

export async function seedPost(
  brand: SeededBrand,
  author: SeededUser,
  values: Omit<typeof schema.posts.$inferInsert, 'workspaceId' | 'createdBy'>,
): Promise<string> {
  const db = createDb(databaseUrl());
  try {
    const [ws] = await db
      .select({ id: schema.workspaces.id })
      .from(schema.workspaces)
      .where(eq(schema.workspaces.slug, brand.slug));
    if (!ws) throw new Error(`no brand with slug ${brand.slug}`);
    const [post] = await db
      .insert(schema.posts)
      .values({ ...values, workspaceId: ws.id, createdBy: author.id })
      .returning({ id: schema.posts.id });
    if (!post) throw new Error('post insert returned no row');
    return post.id;
  } finally {
    await db.$client.end();
  }
}

/**
 * Undoes a run's footprint without cascading deletes: the seeded brands (and any brand a spec
 * created, listed in `member`) are archived, so they drop out of /api/me and every dev Owner's
 * brand switcher, and the seeded users' sessions are deleted. The user and brand rows stay (audit
 * and membership rows may point at them).
 */
export async function retireSeeded(users: SeededUser[]): Promise<void> {
  if (users.length === 0) return;
  const slugs = users.flatMap((u) => [...u.member, ...u.other].map((b) => b.slug));
  const db = createDb(databaseUrl());
  try {
    if (slugs.length > 0) {
      // Connected accounts are leaf rows: dropping them frees the (stub) accounts for later runs.
      const ids = (
        await db
          .select({ id: schema.workspaces.id })
          .from(schema.workspaces)
          .where(inArray(schema.workspaces.slug, slugs))
      ).map((w) => w.id);
      if (ids.length > 0) {
        await db
          .delete(schema.workspaceAccounts)
          .where(inArray(schema.workspaceAccounts.workspaceId, ids));
      }
      await db
        .update(schema.workspaces)
        .set({ archivedAt: new Date() })
        .where(inArray(schema.workspaces.slug, slugs));
    }
    await db.delete(schema.sessions).where(
      inArray(
        schema.sessions.userId,
        users.map((u) => u.id),
      ),
    );
  } finally {
    await db.$client.end();
  }
}

/**
 * A posted post on both platforms in `brand`, with the numbers Meta would have reported, plus a
 * draft, so the Posts screen has something to filter. Rows go when the brand is archived.
 */
export async function seedPostedPost(
  brand: SeededBrand,
  author: SeededUser,
  caption: string,
): Promise<{ postedId: string; draftId: string }> {
  const db = createDb(databaseUrl());
  try {
    const [ws] = await db
      .select({ id: schema.workspaces.id })
      .from(schema.workspaces)
      .where(eq(schema.workspaces.slug, brand.slug));
    if (!ws) throw new Error(`no brand with slug ${brand.slug}`);
    const at = new Date(Date.now() - 2 * 86_400_000);
    const [posted, draft] = await db
      .insert(schema.posts)
      .values([
        {
          workspaceId: ws.id,
          createdBy: author.id,
          platforms: ['instagram', 'facebook'],
          status: 'published',
          instagramCaption: caption,
          facebookCaption: caption,
          scheduledAt: at,
        },
        {
          workspaceId: ws.id,
          createdBy: author.id,
          platforms: ['instagram'],
          instagramCaption: 'A draft nobody has sent yet',
        },
      ])
      .returning({ id: schema.posts.id });
    if (!posted || !draft) throw new Error('post insert returned no row');
    const numbers = (reach: number, likes: number, more: object) => ({
      reach,
      likes,
      comments: 2,
      shares: 1,
      saves: null,
      clicks: null,
      ...more,
    });
    await db.insert(schema.postTargets).values([
      {
        postId: posted.id,
        platform: 'instagram',
        status: 'published',
        nextAttemptAt: at,
        publishedAt: at,
        externalId: 'e2e-ig',
        permalink: 'https://www.instagram.com/p/e2e',
        metrics: numbers(1000, 80, { saves: 5 }),
        metricsAt: new Date(),
      },
      {
        postId: posted.id,
        platform: 'facebook',
        status: 'published',
        nextAttemptAt: at,
        publishedAt: at,
        externalId: 'e2e-fb',
        metrics: numbers(200, 20, { clicks: 9 }),
        metricsAt: new Date(),
      },
    ]);
    return { postedId: posted.id, draftId: draft.id };
  } finally {
    await db.$client.end();
  }
}
