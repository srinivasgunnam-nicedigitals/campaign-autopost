# Phases 2 and 3: Posts, AI Drafts and Publishing

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkboxes.

**Goal:** Upload media, get AI drafts (or write your own), approve, and have the worker publish to Facebook and Instagram at the scheduled time.

**Architecture:** Posts live in Postgres. The API owns uploads, editing and approval. The worker drafts with AI (BullMQ `ai` queue) and publishes by polling Postgres every 30 s for due targets. Server code both processes need moves to a new `@cap/core` package.

**Tech Stack:** as Phase 1, plus `@fastify/multipart`, `sharp`, `@anthropic-ai/sdk`; Gemini and OpenAI over `fetch`; `ffmpeg` in the worker image.

**Spec:** the project brief and `CLAUDE.md` (Decisions); screens `docs/mockups/{NewPost,Review,Calendar,Main,Settings}.dc.html`.

The user chose on 2026-12-03 to build both phases together and to add the AI key afterwards.

## Global Constraints

- Every post, campaign, media and profile query filters by `workspaceId`; unknown id or other brand → 404.
- Nothing publishes unless status is `approved`; the AI never changes status past `in_review`.
- Editing content or media of an approved post returns it to `in_review` and clears the approval. `publishing`/`published` posts cannot be edited.
- Approving needs `post.approve`; the one exception: a creator may approve their own post when `workspaces.allow_self_approval` (the wording already in Settings).
- Hashtags ≤ 5 keeping brand then campaign tags. Instagram caption ≤ 2200 characters, hook ≤ 125. Limits live in `packages/shared/src/limits.ts`.
- Without `AI_PROVIDER` and `AI_API_KEY` the app works with hand-written captions and says AI isn't set up.
- Times are shown and entered in `Asia/Kolkata`.
- Every approve, send-back, schedule, cancel, delete writes an audit row in the same transaction.
- No secret, token or presigned URL in logs. UI copy in plain English, one main button per screen, no raw `<select>`.
- Migrations are append-only (new: 0004). No commits unless the user asks.

## Review Focus

1. A publish call whose outcome is unknown (timeout, worker killed mid-publish): never retried automatically; marked failed with "check the page before retrying". A double post is worse than a late one.
2. A post edited or unscheduled while the worker is picking it up: the claim re-reads status under a row lock; an unapproved post is never published.
3. One platform succeeds and the other fails: the succeeded one is never posted again on retry.
4. A file whose name or declared type lies about its content: type comes from the bytes; anything else is rejected.
5. An AI reply that is not the expected JSON, or a missing key: the post stays editable with a plain message.

---

### Task 1: `@cap/core`, schema 0004, shared rules

**Files:** Create `packages/core/{package.json,tsconfig.json,src/{index,graph,tokens,storage,page-token}.ts}`; modify `apps/api/src/{meta/graph,crypto/tokens,storage}.ts` into re-exports; create `packages/db/src/schema/posts.ts`; create `packages/shared/src/{limits,guardrails}.ts`, `schemas/posts.ts`, `time.ts`.

**Interfaces (produces):**
- Tables `brand_profiles(workspace_id pk, voice, banned_words[], brand_hashtags[], best_posts[])`, `campaigns(id, workspace_id, name, goal, offer, audience, cta, link, hashtags[])`, `posts(id, workspace_id, campaign_id, created_by, status, platforms[], note, send_back_note, instagram_caption, facebook_caption, hashtags[], alt_text, cover_text, ai_status, ai_error, ai jsonb, scheduled_at, approved_by, approved_at, version)`, `post_media(id, post_id, position, kind, storage_key, content_type, bytes, width, height)`, `post_targets(id, post_id, platform, status, attempts, next_attempt_at, claimed_at, container_id, external_id, error, published_at)`.
- `status`: `draft | in_review | approved | published | failed`; target status: `pending | publishing | published | failed`.
- `applyGuardrails(draft, rules) → { hashtags, issues: string[], fixable: string[] }`, `trimHashtags`, `addUtm(link, platform, campaignName)`.

- [ ] Tests first: `packages/shared/test/guardrails.test.ts` (trim keeps brand and campaign tags; banned word, "guaranteed", over-long hook, percent not in brief are flagged), then implement.
- [ ] Generate migration 0004; `pnpm test`, `pnpm typecheck` pass.

### Task 2: API for profile, campaigns, media, posts, approval

**Files:** Create `apps/api/src/posts/{routes,service,media}.ts`, `apps/api/src/brand/routes.ts`; modify `app.ts`, `deps.ts`, `queue.ts`; test `apps/api/test/posts.int.test.ts`.

**Interfaces (produces), all under `/api/workspaces/:slug`:** `GET|PUT /brand-profile`; `GET|POST /campaigns`, `PATCH /campaigns/:id`; `GET|POST /posts`, `GET|PATCH|DELETE /posts/:id`; `POST /posts/:id/media` (multipart), `DELETE /posts/:id/media/:mediaId`; `POST /posts/:id/{draft,submit,approve,send-back,unschedule,retry}`; `PUT /posts/:id/schedule`. `deps.aiQueue.enqueue({postId})`, `deps.aiEnabled`.

- [ ] Tests first: isolation 404; creator cannot approve; self-approval toggle; edit after approval resets; approve requires media, caption and a future time; Instagram requires media; lying file type rejected.
- [ ] Implement; integration tests pass.

### Task 3: AI drafts

**Files:** Create `packages/core/src/ai/{types,prompt,claude,gemini,openai,provider,draft,frames}.ts`; `apps/worker/src/jobs/ai-draft.ts`.

**Interfaces:** `createAiProvider(env) → AiProvider | null`; `AiProvider.generate({system, text, media}) → Promise<string>`; `runDraft(deps, postId) → Promise<void>`. Env: `AI_PROVIDER` (`claude|gemini|openai`), `AI_API_KEY`, `AI_MODEL` (optional).

- [ ] Tests first against saved replies: valid JSON saved with trimmed hashtags; one retry on over-long caption; bad JSON → `ai_status='failed'` with a plain message.

### Task 4: Publishing, retries, alerts

**Files:** Create `packages/core/src/publish/{facebook,instagram,engine}.ts`; modify `apps/worker/src/{main,email}.ts`, `packages/shared/src/email.ts`; create `apps/worker/src/templates/alert.ts`.

**Interfaces:** `runDuePublishes(deps, now) → Promise<number>`; retry delays 1, 5, 15 minutes, 4 attempts; email job `{kind:'alert', to, workspaceName, subject, message, link}`.

- [ ] Tests first (Graph stub): both platforms publish once; Review Focus 1–3; fourth failure sends alerts; a post more than 15 minutes late publishes and alerts.

### Task 5: Screens

**Files:** `apps/web/src/app/(app)/w/[slug]/{home,new,review,calendar}/…`, `review/[id]`, settings `BrandVoiceSection.tsx` and `CampaignsSection.tsx`.

- [ ] Brand voice and campaigns in Settings; New post (upload, brief, platforms, AI or manual); Review list and post page (preview, edit, versions, time, approve, send back); Calendar month with drag to reschedule; Home lists.
- [ ] `pnpm --filter @cap/web build` passes; click through the whole flow locally.

### Task 6: Safety fixes (CLAUDE.md Pending B), infra, docs

- [ ] Production refuses `change-me*` secrets; least-privilege MinIO app user; `Content-Disposition` on objects; backup success ping and local-copy cap; worker healthcheck.
- [ ] Update env examples, Dockerfiles, `docs/deploy.md`, `CLAUDE.md` status.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration` all pass.

Out of scope: WhatsApp, analytics, inbox, audio transcripts, daily token health check.
