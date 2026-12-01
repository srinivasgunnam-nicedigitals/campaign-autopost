import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDb, schema } from '@cap/db';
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
  try {
    await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(schema.users)
        .values({ email, name: 'E2E Shell', passwordHash: await hash(password) })
        .returning({ id: schema.users.id });
      if (!user) throw new Error('user insert returned no row');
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
    email,
    password,
    member: brands.slice(0, memberOf),
    other: brands.slice(memberOf),
  };
}
