import { type Db, schema } from '@cap/db';

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error('expected a row');
  return v;
}

let n = 0;

/** A brand with one author, a campaign and one post carrying one photo. */
export async function seedPost(
  db: Db,
  post: Partial<typeof schema.posts.$inferInsert> = {},
  media: ('image' | 'video')[] = ['image'],
) {
  n += 1;
  const [ws] = await db
    .insert(schema.workspaces)
    .values({ name: `Brand ${n}`, slug: `brand-${n}` })
    .returning();
  const [user] = await db
    .insert(schema.users)
    .values({ email: `author${n}@example.com` })
    .returning();
  const workspaceId = must(ws).id;
  await db
    .insert(schema.workspaceMembers)
    .values({ workspaceId, userId: must(user).id, role: 'admin' });
  const [campaign] = await db
    .insert(schema.campaigns)
    .values({
      workspaceId,
      name: 'Diwali Sale',
      offer: '30% off',
      link: 'https://shop.example.com/',
      hashtags: ['#Diwali'],
    })
    .returning();
  const [row] = await db
    .insert(schema.posts)
    .values({
      workspaceId,
      campaignId: must(campaign).id,
      createdBy: must(user).id,
      platforms: ['instagram', 'facebook'],
      ...post,
    })
    .returning();
  const postId = must(row).id;
  await db.insert(schema.postMedia).values(
    media.map((kind, i) => ({
      postId,
      position: i + 1,
      kind,
      storageKey: `k/${n}/${i}`,
      contentType: kind === 'image' ? 'image/jpeg' : 'video/mp4',
      bytes: 10,
    })),
  );
  return { workspaceId, userId: must(user).id, postId };
}
