# Reach-friendly AI drafts — design

Date: 2026-12-03. Asked for by the user: "the caption and hashtags generated should be seo
friendly, unique and help us get the best reach to the posts". Approved as proposed, to be built
by Codex from the plan `docs/superpowers/plans/2026-12-03-reach-friendly-drafts.md`.

## Why

Drafts today follow only length and fact rules (`packages/core/src/ai/prompt.ts`). Nothing tells
the AI how people find posts (Instagram and Facebook search read captions, alt text and hashtags),
nothing stops it repeating last week's caption, and nothing keeps out habits that cut reach.

## Goals

- **Searchable:** what the post is about, in the words people would type, appears in the first
  line, in the caption and in the photo description, read naturally. No keyword stuffing.
- **Specific hashtags:** about the subject, product, place or audience. Generic tags
  (`#love`, `#instagood`, `#viral`, `#fyp`…) are dropped.
- **Unique:** the AI sees the brand's 10 most recent captions, each with its stored hashtags, and
  is told not to reuse their openings or phrases and to vary the post-specific hashtags (brand
  and campaign tags stay). The two alternatives each take a different angle. Code cannot prove
  originality, so the contract is: a matching Instagram first line is flagged and retried once;
  if the second draft still matches, it is saved with the warning for the reviewer.
- **Reach:** a strong first line, one clear call to action, no engagement bait ("tag a friend",
  "like and share", "comment YES"). Meta documents demoting this in Facebook Feed and discusses it
  in Instagram's recommendation guidance. A bait phrase is flagged and retried once, the same way.

## Non-goals

- No live trend or search-volume data (no such API is used).
- No new screens, settings fields or database migrations.
- No change to the 5-hashtag limit or the brand-then-campaign order.
- Facebook captions still carry no hashtags.

## Approaches

1. **Prompt only** — cheapest, but nothing checks the result.
2. **Prompt + recent captions + deterministic checks** (chosen) — the prompt teaches, the recent
   captions make uniqueness possible, and the guardrails catch what can be checked with code
   (generic tags, repeated first line, bait) and use the existing one-retry rule.
3. **A second AI pass that scores the draft** — doubles cost and time for a gain nobody can
   measure yet.

## Decisions

- History = every post of the same brand except this one, whatever its status, with a
  non-empty Instagram caption. Drafts and posts waiting for approval count on purpose: a batch of
  posts drafted together must not repeat each other. Newest `updated_at` first, `id` as the
  tie-breaker, at most 10; each caption cut to 300 characters and sent with its stored hashtags.
  Values live in `DRAFTS` in `limits.ts`.
- Generic hashtags and bait phrases are lists in `limits.ts`, next to `RISKY_CLAIMS`.
- A generic tag the brand or campaign chose on purpose is kept.
- Messages to the reviewer are plain sentences, like the existing ones. The bait message says
  what was found, not what Meta will do: `The caption asks readers to "tag a friend". Try a call
  to action that fits the post.`

## Left to the builder

Exact wording of test fixtures; query shape for recent captions (Drizzle, one query).

## How we'll know

Tests prove the rules reach the AI and the checks fire. Whether reach improves can only be seen
by comparing post results over a few weeks of real posts.
