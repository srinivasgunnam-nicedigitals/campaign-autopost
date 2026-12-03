import { eq, schema } from '@cap/db';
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
