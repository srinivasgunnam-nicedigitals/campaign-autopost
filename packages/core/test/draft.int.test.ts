import { and, eq, inArray, schema } from '@cap/db';
import { type TestDb, withTestDb } from '@cap/db/testing';
import type { AiNotes } from '@cap/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runDraft } from '../src/ai/draft.js';
import type { AiProvider, AiRequest } from '../src/ai/types.js';
import { seedPost } from './seed.js';

let t: TestDb;
beforeAll(async () => {
  t = await withTestDb();
});
afterAll(async () => {
  await t.teardown();
});

const reply = (over: { hook?: string; summary?: string } = {}) =>
  JSON.stringify({
    summary: over.summary ?? 'A lit lamp on a table',
    instagram: {
      hook: over.hook ?? 'Light up your home',
      caption: 'Our festive range is here.',
      hashtags: ['#a', '#b', '#c', '#d', '#e', '#f'],
      altText: 'A lamp',
      coverText: 'Festive',
    },
    facebook: { caption: 'Our festive range is here.', callToAction: 'Shop now' },
    alternatives: ['Second take', 'Third take'],
    issues: ['The photo shows 40% off, but the brief says 30%.'],
  });

function fake(...replies: string[]) {
  const requests: AiRequest[] = [];
  const provider: AiProvider = {
    readsVideo: () => false,
    async generate(req) {
      requests.push(req);
      return replies[Math.min(requests.length, replies.length) - 1] ?? '';
    },
  };
  return { provider, requests };
}

const storage = { getObject: async () => Buffer.from('jpeg') };
const run = (provider: AiProvider, postId: string) =>
  runDraft({ db: t.db, storage, ai: provider, frames: async () => [] }, postId);
const load = async (id: string) => {
  const [p] = await t.db.select().from(schema.posts).where(eq(schema.posts.id, id));
  if (!p) throw new Error('post gone');
  return p;
};
const pending = () => seedPost(t.db, { aiStatus: 'pending' });

describe('runDraft', () => {
  it('saves the draft with trimmed hashtags and never approves anything', async () => {
    const { postId } = await pending();
    const { provider, requests } = fake(reply());
    await run(provider, postId);
    const p = await load(postId);
    expect(p.aiStatus).toBe('done');
    expect(p.status).toBe('draft');
    expect(p.instagramCaption).toBe('Light up your home\n\nOur festive range is here.');
    expect(p.facebookCaption).toBe('Our festive range is here.\n\nShop now');
    expect(p.hashtags).toEqual(['#Diwali', '#a', '#b', '#c', '#d']);
    expect((p.ai as AiNotes).alternatives).toEqual(['Second take', 'Third take']);
    expect((p.ai as AiNotes).issues[0]).toContain('40% off');
    expect(requests[0]?.media).toHaveLength(1);
    expect(requests[0]?.text).toContain('30% off');
  });

  it('asks once more when the first line is too long', async () => {
    const { postId } = await pending();
    const { provider, requests } = fake(reply({ hook: 'x'.repeat(200) }), reply());
    await run(provider, postId);
    expect(requests).toHaveLength(2);
    expect((await load(postId)).instagramCaption).toContain('Light up your home');
  });

  it('records a plain message when the reply cannot be read', async () => {
    const { postId } = await pending();
    await run(fake('sorry, no').provider, postId);
    const p = await load(postId);
    expect(p.aiStatus).toBe('failed');
    expect(p.aiError).toContain('caption yourself');
    expect(p.instagramCaption).toBe('');
  });

  it('says so when it could not look at the video', async () => {
    const { postId } = await seedPost(t.db, { aiStatus: 'pending' }, ['video']);
    await run(fake(reply()).provider, postId);
    expect((await load(postId).then((p) => p.ai as AiNotes)).issues.join(' ')).toContain(
      "couldn't watch the video",
    );
  });

  it('leaves a post alone if someone edited it while the AI was working', async () => {
    const { postId } = await pending();
    const provider: AiProvider = {
      readsVideo: () => false,
      async generate() {
        await t.db
          .update(schema.posts)
          .set({ aiStatus: 'idle', instagramCaption: 'Mine' })
          .where(eq(schema.posts.id, postId));
        return reply();
      },
    };
    await run(provider, postId);
    expect((await load(postId)).instagramCaption).toBe('Mine');
  });
});

const at = (min: number) => new Date(Date.UTC(2026, 0, 1, 0, min));

it('shows this brand’s recent posts with their hashtags, newest first, cut short', async () => {
  const { postId, workspaceId, userId } = await pending();
  const base = { workspaceId, createdBy: userId, platforms: ['instagram'] };
  await t.db.insert(schema.posts).values([
    { ...base, instagramCaption: `Old opening\n${'y'.repeat(400)}`, updatedAt: at(1) },
    { ...base, instagramCaption: 'Newest caption', hashtags: ['#BrassLamps'], updatedAt: at(2) },
    { ...base, instagramCaption: '', updatedAt: at(3) },
  ]);
  const { provider, requests } = fake(reply());
  await run(provider, postId);
  const text = requests[0]?.text ?? '';
  expect(text).toContain('Newest caption\nHashtags: #BrassLamps');
  expect(text).toContain('Old opening');
  expect(text.indexOf('Newest caption')).toBeLessThan(text.indexOf('Old opening'));
  expect(text).toContain('y'.repeat(288));
  expect(text).not.toContain('y'.repeat(289));
});

it('sends only the newest 10, never the post itself, ties broken by id', async () => {
  const { postId, workspaceId, userId } = await seedPost(t.db, {
    aiStatus: 'pending',
    instagramCaption: 'My own earlier draft',
  });
  const base = { workspaceId, createdBy: userId, platforms: ['instagram'] };
  const history = Array.from({ length: 11 }, (_, i) => `History ${String(i).padStart(2, '0')}`);
  await t.db.insert(schema.posts).values(
    history.map((caption, i) => ({
      ...base,
      instagramCaption: caption,
      updatedAt: at(10 + i),
    })),
  );
  const tied = await t.db
    .insert(schema.posts)
    .values([
      { ...base, instagramCaption: 'Tie A', updatedAt: at(5) },
      { ...base, instagramCaption: 'Tie B', updatedAt: at(5) },
    ])
    .returning();
  const { provider, requests } = fake(reply());
  await run(provider, postId);
  const text = requests[0]?.text ?? '';
  expect(text).not.toContain('My own earlier draft');
  expect(text).toContain('History 10');
  expect(text).toContain('History 01');
  expect(text).not.toContain('History 00');
  expect(text).not.toContain('Tie A');
  // Rerun with the 11 History posts out of the way to see the tie order.
  await t.db
    .update(schema.posts)
    .set({ instagramCaption: '' })
    .where(
      and(
        eq(schema.posts.workspaceId, workspaceId),
        inArray(schema.posts.instagramCaption, history),
      ),
    );
  await t.db.update(schema.posts).set({ aiStatus: 'pending' }).where(eq(schema.posts.id, postId));
  const second = fake(reply());
  await run(second.provider, postId);
  const [first, next] = [...tied].sort((a, b) => (a.id < b.id ? 1 : -1));
  const t2 = second.requests[0]?.text ?? '';
  expect(t2.indexOf(first?.instagramCaption ?? '?')).toBeGreaterThanOrEqual(0);
  expect(t2.indexOf(first?.instagramCaption ?? '?')).toBeLessThan(
    t2.indexOf(next?.instagramCaption ?? '?'),
  );
});

it('shows this brand’s history but never another brand’s', async () => {
  await seedPost(t.db, { instagramCaption: 'Secret other brand caption' });
  const { postId, workspaceId, userId } = await pending();
  await t.db.insert(schema.posts).values({
    workspaceId,
    createdBy: userId,
    platforms: ['instagram'],
    instagramCaption: 'Our own last post',
  });
  const { provider, requests } = fake(reply());
  await run(provider, postId);
  expect(requests[0]?.text).toContain('Our own last post');
  expect(requests[0]?.text).not.toContain('Secret other brand caption');
});

// guard: passes before and after the change
it('has no recent-posts block for a brand’s first post', async () => {
  const { postId } = await pending();
  const { provider, requests } = fake(reply());
  await run(provider, postId);
  expect(requests[0]?.text).not.toContain('Recent posts');
});

it('retries once when the first line repeats a recent post', async () => {
  const { postId, workspaceId, userId } = await pending();
  await t.db.insert(schema.posts).values({
    workspaceId,
    createdBy: userId,
    platforms: ['instagram'],
    instagramCaption: 'Light up your home\n\nLast week',
  });
  const { provider, requests } = fake(reply(), reply({ hook: 'A brand new opening' }));
  await run(provider, postId);
  expect(requests).toHaveLength(2);
  expect(requests[1]?.text).toContain('same as a recent post');
  const p = await load(postId);
  expect(p.instagramCaption).toContain('A brand new opening');
  expect((p.ai as AiNotes).issues.join(' ')).not.toContain('same as a recent post');
});

it('keeps the warning when the retry still repeats the opening', async () => {
  const { postId, workspaceId, userId } = await pending();
  await t.db.insert(schema.posts).values({
    workspaceId,
    createdBy: userId,
    platforms: ['instagram'],
    instagramCaption: 'Light up your home\n\nLast week',
  });
  const { provider, requests } = fake(reply(), reply());
  await run(provider, postId);
  expect(requests).toHaveLength(2);
  const p = await load(postId);
  expect(p.aiStatus).toBe('done');
  expect(p.instagramCaption).toContain('Light up your home');
  expect((p.ai as AiNotes).issues).toContain(
    'The first line is the same as a recent post. Try a new opening.',
  );
});

it('retries once when the alternatives open like the main caption', async () => {
  const { postId } = await pending();
  const alike = JSON.parse(reply());
  alike.alternatives = ['Light up your home\nagain', 'Why brass?\nBecause'];
  const { provider, requests } = fake(JSON.stringify(alike), reply());
  await run(provider, postId);
  expect(requests).toHaveLength(2);
  expect(requests[1]?.text).toContain('start the same way');
});

it('keeps the warning when the retry still has matching alternative openings', async () => {
  const { postId } = await pending();
  const alike = JSON.parse(reply());
  alike.alternatives = ['Light up your home\nagain', 'Why brass?\nBecause'];
  const { provider, requests } = fake(JSON.stringify(alike));
  await run(provider, postId);
  expect(requests).toHaveLength(2);
  const p = await load(postId);
  expect(p.aiStatus).toBe('done');
  expect((p.ai as AiNotes).alternatives).toEqual(alike.alternatives);
  expect((p.ai as AiNotes).issues).toContain(
    'Two of the caption versions start the same way. Each version should open differently.',
  );
});

it('retries once when the Instagram caption has a web address', async () => {
  const { postId } = await pending();
  const linked = JSON.parse(reply());
  linked.instagram.caption = 'Shop now at https://shop.example.com/';
  const { provider, requests } = fake(JSON.stringify(linked), reply());
  await run(provider, postId);
  expect(requests).toHaveLength(2);
  expect(requests[1]?.text).toContain('has a web address');
  expect((await load(postId)).instagramCaption).not.toContain('https://');
});
