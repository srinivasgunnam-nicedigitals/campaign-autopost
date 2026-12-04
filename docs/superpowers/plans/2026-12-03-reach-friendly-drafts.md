# Reach-friendly AI drafts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** AI drafts use searchable words and specific hashtags, avoid habits that cut reach, and are steered away from the brand's recent captions; a repeated Instagram opening or engagement bait is flagged and retried once.

**Architecture:** Three layers, no schema change. `packages/shared` gets the word lists and three new checks in `applyGuardrails` (generic hashtags dropped, repeated first line, engagement bait). `packages/core/src/ai/prompt.ts` gets the reach rules and a "recent captions" block (each caption with its hashtags). `packages/core/src/ai/draft.ts` loads the brand's recent posts and passes them to both.

**Retry contract (unchanged flow, made explicit):** a repeated first line or bait phrase is a `fixable` issue, so `write()` asks the AI once more with the problem named. The second draft is saved whatever it says; anything still wrong stays in `ai.issues` for the reviewer. Never more than two AI calls per draft.

**What counts as history:** every post of the same brand except the one being drafted, in any status (drafts and posts waiting for approval included, on purpose, so posts drafted in a batch don't repeat each other), with a non-empty Instagram caption. Newest `updatedAt` first, then `id` descending as the tie-breaker; at most 10.

**Tech Stack:** TypeScript (ESM, strict), Drizzle ORM on Postgres 16, Vitest, Biome, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-03-reach-friendly-drafts-design.md`

## Global Constraints

- No database migration, no new screen, no new setting. Instagram and Facebook only; no WhatsApp or LinkedIn code.
- Hashtag cap stays `LIMITS.hashtags` (5); brand tags first, then campaign tags, then the AI's.
- Facebook captions still carry no hashtags.
- Every new limit or word list lives in `packages/shared/src/limits.ts`.
- Reviewer messages are plain English sentences, like the existing ones in `guardrails.ts`.
- The AI never publishes and never changes a post's `status` (existing `runDraft` rule).
- Every query that reads posts filters by `workspaceId`.
- No `console.log`; comment the *why*. `pnpm lint` 0 warnings, `pnpm typecheck` clean.
- Don't push. Commit on a branch `reach-drafts` off `main`; the user merges.

## Review Focus

1. Both attempts still repeat a recent opening: exactly two AI calls, and the saved draft keeps the warning. (Task 3 test)
2. Re-drafting a post that already has a caption: its own caption is never shown as "history". (Task 3 test)
3. Another brand's captions never reach this brand's prompt, while this brand's do. (Task 3 test)
4. A generic tag the brand itself chose (brand hashtag `#love`) is kept, not dropped. (Task 1 test)
5. Repeated-first-line check ignores case, spaces and punctuation, and an empty first line never matches. (Task 1 test)

Tests that would already pass before the feature exists (guards, not proof) are marked **guard** in their step; every other new test must be seen failing first.

---

### Task 1: Word lists and new guardrail checks

**Files:**
- Modify: `packages/shared/src/limits.ts`
- Modify: `packages/shared/src/guardrails.ts`
- Test: `packages/shared/test/guardrails.test.ts`

**Interfaces:**
- Produces, in `limits.ts`:
  - `export const DRAFTS = { recentCaptions: 10, recentCaptionChars: 300 } as const;`
  - `export const GENERIC_HASHTAGS = ['love','instagood','photooftheday','instadaily','follow','followme','followforfollow','like4like','likeforlikes','viral','trending','explore','explorepage','fyp','foryou','reels','reelsinstagram','instagram','picoftheday','happy'] as const;` (lower case, no `#`)
  - `export const ENGAGEMENT_BAIT = ['tag a friend','tag your friends','like and share','like & share','share this post','comment yes','comment below if','double tap','follow for more','link in bio to win'] as const;`
- Produces, in `guardrails.ts`:
  - `GuardrailRules` gains `recentHooks?: string[]` (first lines of recent captions; absent = none).
  - `trimHashtags(tags, brandTags, campaignTags)` — same signature; now drops AI tags whose lower-cased word is in `GENERIC_HASHTAGS`. Brand and campaign tags are never dropped.
  - `applyGuardrails` returns the same `{ hashtags, issues, fixable }`, with two new checks below.

- [ ] **Step 1: Write the failing tests** (add to `guardrails.test.ts`)

```ts
describe('trimHashtags and generic tags', () => {
  it('drops generic tags the AI suggested', () => {
    expect(trimHashtags(['#love', '#HandmadeLamps', '#FYP', '#DiwaliDecor'], [], [])).toEqual([
      '#HandmadeLamps',
      '#DiwaliDecor',
    ]);
  });
  it('keeps a generic tag the brand or campaign chose', () => {
    expect(trimHashtags(['#love'], ['#love'], ['#viral'])).toEqual(['#love', '#viral']);
  });
});

describe('applyGuardrails reach checks', () => {
  it('flags a first line that repeats a recent post, for a retry', () => {
    const out = applyGuardrails(
      { ...draft, instagramCaption: 'Light up your home!\nNew range' },
      { ...rules, recentHooks: ['  light up your HOME ', 'Other'] },
    );
    expect(out.issues).toContain('The first line is the same as a recent post. Try a new opening.');
    expect(out.fixable).toContain('The first line is the same as a recent post. Try a new opening.');
  });
  it('never matches an empty first line', () => {
    const out = applyGuardrails(
      { ...draft, instagramCaption: '\nBody' },
      { ...rules, recentHooks: [''] },
    );
    expect(out.issues.join(' ')).not.toContain('recent post');
  });
  it('flags engagement bait, for a retry', () => {
    const out = applyGuardrails(
      { ...draft, facebookCaption: 'Tag a friend who needs this!' },
      rules,
    );
    expect(out.issues).toContain(
      'The caption asks readers to "tag a friend". Try a call to action that fits the post.',
    );
    expect(out.fixable).toHaveLength(1);
  });
  // guard: passes before and after the change
  it('stays quiet without recent hooks', () => {
    expect(applyGuardrails(draft, rules).issues).toEqual([]);
  });
});
```

- [ ] **Step 2: Run to see them fail**

Run: `pnpm exec vitest run packages/shared/test/guardrails.test.ts`
Expected: FAIL — generic tags still present; no repeat or bait issues. The guard and the "empty first line" test may pass already.

- [ ] **Step 3: Implement**

In `limits.ts` add the three constants above. In `guardrails.ts`:
- `trimHashtags`: build the brand/campaign set first; filter AI tags whose `word.toLowerCase()` is in `GENERIC_HASHTAGS`.
- Repeat check: compare `normal(hook)` with `normal(h)` for each `rules.recentHooks ?? []`, where `normal` lower-cases, removes every non letter/number character (`/[^\p{L}\p{N}]/gu`). Skip when `normal(hook)` is empty. On a match push the exact message from the test with `tooLong` (it is fixable). Push it at most once.
- Bait check: for each phrase in `ENGAGEMENT_BAIT`, if `mentions(all, phrase)` push `` `The caption asks readers to "${phrase}". Try a call to action that fits the post.` `` via `tooLong`; stop at the first match.
- Rename the local helper `tooLong` to `retry` now that it covers more than length (behaviour unchanged).

- [ ] **Step 4: Run to see them pass, plus the whole shared suite**

Run: `pnpm exec vitest run packages/shared`
Expected: all pass (existing tests unchanged).

- [ ] **Step 5: Commit**

```bash
git add packages/shared
git commit -m "feat: drafts drop generic hashtags and flag repeated openings and engagement bait"
```

---

### Task 2: Reach rules and recent captions in the prompt

**Files:**
- Modify: `packages/core/src/ai/prompt.ts`
- Test: `packages/core/test/prompt.test.ts` (new, unit — no database)

**Interfaces:**
- Produces: `export interface RecentPost { caption: string; hashtags: string[] }` and `Brief` gains `recentPosts: RecentPost[]`. `briefText(b)` adds, when non-empty, a block starting with the exact line `Recent posts from this brand. Do not reuse their first lines or phrases, and vary the post-specific hashtags (keep the brand and campaign tags):` followed by one entry per post, separated by `\n---\n`. An entry is the caption, then — only when it has tags — a line `Hashtags: ` + the tags joined by a space. Nothing is added when the list is empty.
- Produces: `SYSTEM` keeps every current line and adds the reach rules below, worded exactly:

```
Write for reach and search:
- Say what the post is about in the words people would search for, early in instagram.hook,
  again naturally in the caption and in instagram.altText. Never stuff keywords.
- instagram.hashtags: specific to the subject, product, place or audience. No generic tags such
  as #love, #instagood, #viral or #fyp.
- instagram.altText: plainly describe what is in the media, including any visible text.
- Give one clear call to action. No engagement bait such as "tag a friend" or "like and share".
- Be original: do not repeat the openings or phrases of the recent posts. Vary the
  post-specific hashtags from their sets, but keep the brand and campaign hashtags.
- The two alternatives must each take a different angle from the main caption and each other.
```

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { type Brief, briefText, SYSTEM } from '../src/ai/prompt.js';

const brief: Brief = {
  brandName: 'Lamps Co', voice: '', bannedWords: [], brandHashtags: [], bestPosts: [],
  campaign: null, note: '', isVideo: false, recentPosts: [],
};

describe('prompt', () => {
  it('tells the AI to write for search and reach', () => {
    for (const phrase of ['words people would search for', 'No generic tags', 'engagement bait',
      'different angle', 'do not repeat the openings', 'keep the brand and campaign hashtags']) {
      expect(SYSTEM).toContain(phrase);
    }
  });
  it('lists recent posts with their hashtags', () => {
    const text = briefText({
      ...brief,
      recentPosts: [
        { caption: 'First old one', hashtags: ['#LampsCo', '#BrassLamps'] },
        { caption: 'Second old one', hashtags: [] },
      ],
    });
    expect(text).toContain('Recent posts from this brand.');
    expect(text).toContain('First old one\nHashtags: #LampsCo #BrassLamps\n---\nSecond old one');
    expect(text).not.toContain('Second old one\nHashtags');
  });
  // guard: passes before and after the change
  it('leaves the block out when there are none', () => {
    expect(briefText(brief)).not.toContain('Recent posts');
  });
});
```

- [ ] **Step 2: Run to see them fail**

Run: `pnpm exec vitest run packages/core/test/prompt.test.ts`
Expected: the first two FAIL (missing phrases / no block); the guard passes.

- [ ] **Step 3: Implement** `RecentPost`, the `Brief` field, the `briefText` block (placed after the "Past posts that did well" line) and the `SYSTEM` text above. Add `recentPosts: []` in `draft.ts` for now so the build stays green; Task 3 fills it.

- [ ] **Step 4: Run to see them pass**

Run: `pnpm exec vitest run packages/core/test/prompt.test.ts && pnpm typecheck`
Expected: tests pass, typecheck clean.

- [ ] **Step 5: Commit**

```bash
git add packages/core
git commit -m "feat: AI prompt writes for search and reach and sees recent captions"
```

---

### Task 3: Load the brand's recent captions into each draft

**Files:**
- Modify: `packages/core/src/ai/draft.ts` (`context()` and `write()`)
- Test: `packages/core/test/draft.int.test.ts`
- Modify: `CLAUDE.md` (AI row in Decisions; Pending B note)

**Interfaces:**
- Consumes: `DRAFTS` (Task 1), `GuardrailRules.recentHooks` (Task 1), `RecentPost` and `Brief.recentPosts` (Task 2).
- Produces: in `context()`, one Drizzle query selecting `instagramCaption` and `hashtags` from posts where `workspaceId = post.workspaceId`, `id <> post.id`, `instagramCaption <> ''` (any `status`), ordered by `updatedAt` desc then `id` desc, limit `DRAFTS.recentCaptions`. Each row becomes `{ caption: instagramCaption.slice(0, DRAFTS.recentCaptionChars), hashtags }` in `brief.recentPosts`. In `write()`, `rules.recentHooks = brief.recentPosts.map((p) => p.caption.split('\n')[0] ?? '')`. The retry flow in `write()` is unchanged: one retry at most, the second result is saved with its remaining issues.

- [ ] **Step 1: Write the tests** (add to `draft.int.test.ts`; seed extra posts with `t.db.insert(schema.posts)` using the `workspaceId` and `userId` that `seedPost` returns; `const at = (min: number) => new Date(Date.UTC(2026, 0, 1, 0, min))`)

```ts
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
    aiStatus: 'pending', instagramCaption: 'My own earlier draft',
  });
  const base = { workspaceId, createdBy: userId, platforms: ['instagram'] };
  await t.db.insert(schema.posts).values(
    Array.from({ length: 11 }, (_, i) => ({
      ...base, instagramCaption: `History ${String(i).padStart(2, '0')}`, updatedAt: at(10 + i),
    })),
  );
  const tied = await t.db.insert(schema.posts).values([
    { ...base, instagramCaption: 'Tie A', updatedAt: at(5) },
    { ...base, instagramCaption: 'Tie B', updatedAt: at(5) },
  ]).returning();
  const { provider, requests } = fake(reply());
  await run(provider, postId);
  const text = requests[0]?.text ?? '';
  expect(text).not.toContain('My own earlier draft');
  expect(text).toContain('History 10');
  expect(text).toContain('History 01');
  expect(text).not.toContain('History 00');
  expect(text).not.toContain('Tie A');
  // Rerun with the 11 History posts out of the way to see the tie order.
  await t.db.update(schema.posts).set({ instagramCaption: '' })
    .where(like(schema.posts.instagramCaption, 'History %'));
  await t.db.update(schema.posts).set({ aiStatus: 'pending' }).where(eq(schema.posts.id, postId));
  const second = fake(reply());
  await run(second.provider, postId);
  const [first, next] = [...tied].sort((a, b) => (a.id < b.id ? 1 : -1));
  const t2 = second.requests[0]?.text ?? '';
  expect(t2.indexOf(first?.instagramCaption ?? '?')).toBeGreaterThanOrEqual(0);
  expect(t2.indexOf(first?.instagramCaption ?? '?')).toBeLessThan(t2.indexOf(next?.instagramCaption ?? '?'));
});

it('shows this brand’s history but never another brand’s', async () => {
  await seedPost(t.db, { instagramCaption: 'Secret other brand caption' });
  const { postId, workspaceId, userId } = await pending();
  await t.db.insert(schema.posts).values({
    workspaceId, createdBy: userId, platforms: ['instagram'], instagramCaption: 'Our own last post',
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
    workspaceId, createdBy: userId, platforms: ['instagram'],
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
    workspaceId, createdBy: userId, platforms: ['instagram'],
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
```

Add `like` to the `@cap/db` import if it is re-exported there; otherwise import it from `drizzle-orm`, matching how `eq` is imported.

Note: the existing fixture's hashtags are `#a`…`#f`, none generic, and its hook "Light up your home" only repeats where a test seeds it, so existing tests keep their expectations.

- [ ] **Step 2: Run to see them fail**

Run: `pnpm docker:up` (if not running), then `pnpm exec vitest run packages/core/test/draft.int.test.ts`
Expected: every new test FAILS except the guard; the five existing ones pass.

- [ ] **Step 3: Implement** the query and wiring described in Interfaces.

- [ ] **Step 4: Run everything**

Run: `pnpm exec vitest run packages/core/test/draft.int.test.ts && pnpm test && pnpm lint && pnpm typecheck`
Expected: all pass, lint 0 warnings.

- [ ] **Step 5: Update `CLAUDE.md`**
- Decisions → AI row: append "Drafts write for search and reach: searchable words in the first line, caption and alt text; specific hashtags (generic ones dropped); the brand's last 10 captions and their hashtags are shown so openings and tag sets vary; engagement bait is flagged."
- Decisions → Guardrails row: append "generic hashtags dropped; a first line repeating a recent post and engagement bait are flagged and retried."
- Pending B: add "Reach-friendly drafts built 2026-12-03 (branch `reach-drafts`); whether reach improves is judged from post results over a few weeks."

- [ ] **Step 6: Commit**

```bash
git add packages/core CLAUDE.md
git commit -m "feat: drafts see the brand's recent posts; a repeated opening is flagged and retried once"
```

---

### Task 4: Distinct alternatives and one Instagram call to action

Added 2026-12-03 after the first live check: the two alternatives took the same angle, and the
Instagram caption repeated its call to action (the plan never said where it goes). Same branch,
`reach-drafts`.

**Files:**
- Modify: `packages/core/src/ai/prompt.ts` (`SYSTEM`)
- Modify: `packages/shared/src/guardrails.ts` (`CaptionDraft`, `applyGuardrails`)
- Modify: `packages/shared/src/limits.ts` (comments only)
- Modify: `packages/core/src/ai/draft.ts` (`write()` passes the alternatives)
- Test: `packages/core/test/prompt.test.ts`, `packages/shared/test/guardrails.test.ts`, `packages/core/test/draft.int.test.ts`

**Interfaces:**
- Consumes: `normalizeHook` and `retry` inside `guardrails.ts` (Task 1).
- Produces: `CaptionDraft` gains `alternatives?: string[]` (absent = none). `applyGuardrails` adds one fixable issue, worded exactly `Two of the caption versions start the same way. Each version should open differently.`, when any two of [main first line, first line of each alternative] are equal after `normalizeHook` (empty first lines never match). Pushed at most once.
- Produces: `SYSTEM` changes, worded exactly:
  - The `instagram.caption` line becomes: `- instagram.caption: the rest of the caption, without hashtags. End it with the one call to action; do not put a call to action in instagram.hook.`
  - The `facebook.caption and facebook.callToAction` line becomes: `- facebook.caption: without hashtags and without a call to action. facebook.callToAction: the one call to action.`
  - The `alternatives` line becomes: `- alternatives: exactly two other complete Instagram captions, without hashtags, each ending with one call to action. The first leads with the benefit to the reader; the second opens with a question or a short moment from the reader's day. Neither starts with the same words as instagram.hook or as each other.`
  - Under "Write for reach and search", replace the "Give one clear call to action…" line with: `- One clear call to action per caption, said once. No engagement bait such as "tag a friend" or "like and share".`
  - Remove the last line ("The two alternatives must each take a different angle…"): the alternatives line now says it.
- Comments in `limits.ts`: one `/** … */` line above each of `DRAFTS` ("How many of the brand's recent posts a draft sees, and how much of each."), `GENERIC_HASHTAGS` ("Tags too broad to help anyone find a post; dropped when the AI suggests them, kept when the brand or campaign chose them.") and `ENGAGEMENT_BAIT` ("Phrases Meta treats as engagement bait; a draft using one is retried once.").

- [ ] **Step 1: Write the failing tests**

In `prompt.test.ts`, extend the phrase list of 'tells the AI to write for search and reach' with:
`'do not put a call to action in instagram.hook'`, `'leads with the benefit to the reader'`,
`'opens with a question'`, `'said once'`; and add:

```ts
it('no longer asks for a call to action in the Facebook caption itself', () => {
  expect(SYSTEM).toContain('facebook.caption: without hashtags and without a call to action');
});
```

In `guardrails.test.ts`, inside 'applyGuardrails reach checks':

```ts
const same = 'Two of the caption versions start the same way. Each version should open differently.';
it('flags an alternative that opens like the main caption, for a retry', () => {
  const out = applyGuardrails(
    { ...draft, instagramCaption: 'Brass lamps are back\nMore', alternatives: ['Brass lamps are BACK!\nX', 'Why a lamp?\nY'] },
    rules,
  );
  expect(out.fixable).toEqual([same]);
});
it('flags two alternatives that open alike', () => {
  const out = applyGuardrails(
    { ...draft, alternatives: ['Same start\nA', 'same start.\nB'] },
    rules,
  );
  expect(out.issues).toEqual([same]);
});
// guard: passes before and after the change
it('is quiet when every version opens differently or is empty', () => {
  const out = applyGuardrails({ ...draft, alternatives: ['Other start\nA', '\nB'] }, rules);
  expect(out.issues).toEqual([]);
});
```

In `draft.int.test.ts`:

```ts
it('retries once when the alternatives open like the main caption', async () => {
  const { postId } = await pending();
  const alike = JSON.parse(reply());
  alike.alternatives = ['Light up your home\nagain', 'Why brass?\nBecause'];
  const { provider, requests } = fake(JSON.stringify(alike), reply());
  await run(provider, postId);
  expect(requests).toHaveLength(2);
  expect(requests[1]?.text).toContain('start the same way');
});
```

(`reply()`'s default alternatives, "Second take" and "Third take", open differently from its hook, so existing tests are unaffected.)

- [ ] **Step 2: Run to see them fail**

Run: `pnpm exec vitest run packages/core/test/prompt.test.ts packages/shared/test/guardrails.test.ts packages/core/test/draft.int.test.ts`
Expected: the new tests FAIL except the guard; all earlier tests pass.

- [ ] **Step 3: Implement** the `SYSTEM` wording, the `CaptionDraft.alternatives` field and check, the three comments, and in `write()` pass `alternatives: reply.alternatives.slice(0, 2)` inside `captions` to `applyGuardrails` (do not change what is saved).

- [ ] **Step 4: Run everything**

Run: `pnpm test && pnpm exec vitest run packages/core/test/draft.int.test.ts && pnpm exec biome check apps packages infra && pnpm typecheck`
Expected: all pass, 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add packages
git commit -m "feat: alternatives take set angles and each caption says its call to action once"
```

---

### Task 5: No web addresses in Instagram captions; the offer said differently in each version

Added 2026-12-03 after the Task 4 live check, once `reach-drafts` was merged into `main`
(`5981aed`). Work on a new branch `drafts-no-links` from `main`.

The live check found two problems:
- **Web addresses in Instagram captions.** Every Instagram version ended "Browse the collection
  at https://shop.example.com/". Instagram does not make caption links tappable, and
  `composeCaption` would swap the address for the longer UTM-tagged one. Facebook already gets
  the campaign link added automatically, so the AI never needs to write it.
- **Repeated wording.** Almost the same offer sentence ("The Diwali Sale offers 30% off. Browse the
  collection…") appeared in all six versions across the two posts.

Decision on the repeated wording: fix it with the prompt only, with no code check. Every post in a
campaign has to mention the same offer, so a sentence-match check would fire on most campaign
posts and use up the one retry.

**Files:**
- Modify: `packages/core/src/ai/prompt.ts` (`SYSTEM`)
- Modify: `packages/shared/src/guardrails.ts` (`applyGuardrails`)
- Modify: `CLAUDE.md` (Guardrails row of Decisions)
- Test: `packages/core/test/prompt.test.ts`, `packages/shared/test/guardrails.test.ts`, `packages/core/test/draft.int.test.ts`

**Interfaces:**
- Consumes: `retry` inside `applyGuardrails` (Task 1), `CaptionDraft.alternatives` (Task 4).
- Produces: `applyGuardrails` adds one fixable issue, worded exactly `The Instagram caption has a web address. Links can't be tapped on Instagram, so leave it out.`, when `instagramCaption` or any alternative matches `/https?:\/\/|\bwww\.[\p{L}\p{N}]/iu`. It is pushed at most once. The Facebook caption is not checked, because `composeCaption` tags a link there.
- Produces: two new lines under "Write for reach and search" in `SYSTEM`, worded exactly:
  - `- Never write a web address in instagram.hook, instagram.caption or alternatives: links cannot be tapped on Instagram. Leave it out of facebook.caption and facebook.callToAction too; the campaign link is added to Facebook automatically.`
  - `- Word the offer and the call to action differently in each of the three versions, and differently from the recent posts.`
- `composeCaption` and what is saved do not change.

- [ ] **Step 1: Write the failing tests**

In `prompt.test.ts`, extend the phrase list of 'tells the AI to write for search and reach' with
`'Never write a web address'`, `'added to Facebook automatically'` and
`'differently in each of the three versions'`.

In `guardrails.test.ts`, inside 'applyGuardrails reach checks':

```ts
const link = "The Instagram caption has a web address. Links can't be tapped on Instagram, so leave it out.";
it('flags a web address in the Instagram caption, for a retry', () => {
  const out = applyGuardrails(
    { ...draft, instagramCaption: 'A short hook\nShop at https://shop.example.com/' },
    rules,
  );
  expect(out.fixable).toEqual([link]);
});
it('flags web addresses in the alternatives once', () => {
  const out = applyGuardrails(
    { ...draft, alternatives: ['Other start\nSee www.shop.com', 'Third start\nhttp://x.com'] },
    rules,
  );
  expect(out.issues).toEqual([link]);
});
// guards: pass before and after the change
it('leaves a web address in the Facebook caption alone', () => {
  const out = applyGuardrails({ ...draft, facebookCaption: 'Shop at https://shop.example.com/' }, rules);
  expect(out.issues).toEqual([]);
});
it('does not take a dotted word for a web address', () => {
  const out = applyGuardrails(
    { ...draft, instagramCaption: 'A short hook\nBuilt with Node.js, 2.5 m wide' },
    rules,
  );
  expect(out.issues).toEqual([]);
});
```

In `draft.int.test.ts`:

```ts
it('retries once when the Instagram caption has a web address', async () => {
  const { postId } = await pending();
  const linked = JSON.parse(reply());
  linked.instagram.caption = 'Shop now at https://shop.example.com/';
  const { provider, requests } = fake(JSON.stringify(linked), reply());
  await run(provider, postId);
  expect(requests).toHaveLength(2);
  expect(requests[1]?.text).toContain('has a web address');
});
```

(`reply()` contains no web address, so existing tests are unaffected.)

- [ ] **Step 2: Run to see them fail**

Run: `pnpm exec vitest run packages/core/test/prompt.test.ts packages/shared/test/guardrails.test.ts packages/core/test/draft.int.test.ts`
Expected: the new tests FAIL except the two guards; all earlier tests pass.

- [ ] **Step 3: Implement** the two `SYSTEM` lines and the check in `applyGuardrails`, placed with
the other Instagram checks before `all` is built. In `CLAUDE.md`, add to the end of the Guardrails
row: `A web address in an Instagram caption or alternative is flagged and retried.`

- [ ] **Step 4: Run everything**

Run: `pnpm test && pnpm exec vitest run packages/core/test/draft.int.test.ts && pnpm exec biome check apps packages infra && pnpm typecheck`
Expected: all pass, 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add packages CLAUDE.md
git commit -m "feat: Instagram drafts carry no web address, and each version words the offer its own way"
```

---

## After the tasks

With a real AI key set locally, for one brand, create two posts with similar photos, at least one
of them a photo with visible text on it. Check, for the main draft **and both alternatives** of
each post:
- the second post's first line differs from the first post's;
- hashtags are specific, and the brand and campaign tags are still there;
- the photo description names what is shown and repeats the visible text;
- one clear call to action and no "tag a friend" or similar;
- (Task 4) the Instagram call to action appears once, at the end, and not in the first line;
  the Facebook call to action is not also in the Facebook caption;
- (Task 4) the first alternative leads with a benefit, the second with a question or a short
  moment, and all three versions open differently;
- (Task 5) no Instagram version contains a web address, the Facebook post ends with the tagged
  campaign link exactly once, and the offer is worded differently in each version.
Report the results to the user before merging, quoting the three versions of each post.
