# Phase 4: WhatsApp Campaigns, Contacts, Cost Estimate and Results

> **On hold (decided 2026-12-03).** For now only Instagram and Facebook posting is built. Do not
> implement this plan until the user says so; when they do, check it against `main` first, since
> the code may have moved on.

> **Implementer: Codex. Reviewer: Claude.** Follow the tasks in order and tick each step as you
> finish it. The reviewer does not write code; findings come back to you.

## How to work

- Read `CLAUDE.md` first (it applies to every agent), then the spec below.
- Create branch `phase-4-whatsapp` from `main`. Do not commit, push or merge unless the user asks.
- Test first: write each task's failing tests, run them and see them fail, then implement.
- If the plan is wrong or unclear, stop and say so in your report. Do not quietly do something
  else, and do not weaken or delete a test to make it pass.
- Never print or commit a secret from `.env`. `.env` holds a real AI key: the e2e setup already
  strips `AI_*`; never run anything else that would call the AI provider.
- Local setup: `pnpm docker:up`, then `pnpm db:migrate`. The user's own `pnpm dev` may be running
  on 3000 (web) and 4000 (API): do not stop it. Run e2e with API 4300 and web 3100, building the
  web into its own folder (`NEXT_DIST_DIR=.next-e2e`, see `CLAUDE.md` E2E notes).
- Nothing in this phase may message a real phone number. Every test uses the Graph stub.
- After each task, report: files changed, the commands you ran with their pass/fail counts,
  anything skipped, and every place you departed from the plan. Then wait for review.

**Goal:** A post can go to WhatsApp as an approved Meta template, sent to the brand's opted-in contacts at the post time, with the contact count and estimated cost shown before approval, contacts imported by CSV as the consent record, STOP honoured, and delivery results shown with the post.

**Architecture:** WhatsApp becomes a third platform of a post (one approval covers all). Contacts and their CSV imports, synced templates and one `whatsapp_sends` row per recipient live in Postgres. Approval snapshots the recipients. The worker sends due rows in small batches on its existing 30 s tick. A new signed Meta webhook records delivery and read receipts and turns a STOP reply into an unsubscribe. Inbox threads stay in Phase 5.

**Tech Stack:** as Phases 1 to 3, plus `libphonenumber-js` (normalising numbers) and `csv-parse` (CSV) in `@cap/shared`/API.

**Spec:** the project brief (https://claude.ai/artifact/C3v1Df5APmJn9nHQgKLaPN: Requirements 6, 9, 10, Per platform → WhatsApp, Costs) and `CLAUDE.md` (Decisions: WhatsApp, Approval, Reliability); screens `docs/mockups/{NewPost,Main,Settings}.dc.html` (WhatsApp option on New post; "WhatsApp, [N] contacts · Est. cost [₹ amount]" on Home; WhatsApp contacts and WhatsApp templates cards in Settings).

## Global Constraints

- Only contacts with a consent date, not unsubscribed, are ever messaged. A CSV import never re-subscribes someone who unsubscribed.
- Numbers are stored in E.164 (`+919876543210`), parsed with default region `IN`; one contact per number per brand.
- Only templates Meta reports as `APPROVED` can be chosen or sent. No free-form marketing text, ever.
- A send whose outcome is unknown (timeout, worker stopped mid-call) is marked failed and never resent. A recipient is messaged at most once per post.
- Approving a WhatsApp post needs the approver to have seen the current contact count; if it changed, 409 with "The contact list changed. Check the count and cost again."
- Every contact, import, template and send query filters by `workspaceId`; another brand's id → 404.
- The webhook trusts nothing it cannot verify: bad or missing `X-Hub-Signature-256` → 401 and no change.
- Never log a phone number, a message body, a webhook body or a presigned URL (log counts, ids, Meta error codes).
- Money is whole paise (`integer`), shown as `₹1,234.50`. Rates live in one settings file with the date they were copied.
- Contacts and templates are managed with `brand.settings` (Admin, Owner); everyone in the brand can read counts.
- Plain English, one main button per screen, shadcn `Select`, touch targets ≥ 44px, controls disabled until `useHydrated()`.
- Migrations are append-only: add `0007` only. No commits unless the user asks.

## Review Focus

1. A worker that dies or times out mid-send: the row stays `sending`/becomes failed, is never sent again, and the rest of the list carries on. Two worker ticks never claim the same row (`FOR UPDATE SKIP LOCKED`).
2. Someone replies STOP after approval but before the post time: their row is `skipped` at send time, and they get one confirmation reply only.
3. Webhook receipts out of order or repeated (`read` before `delivered`, `delivered` twice, `sent` after `read`): a row's status only moves forward; a repeat changes nothing.
4. Messy CSVs: UTF-8 BOM, `Phone Number`/`phone_number` headers, Excel's `9.19876E+11`, numbers without `+91`, the same number twice in one file, `DD/MM/YYYY` dates, a consent date in the future, quoted commas, a 5 MB / 50,000-row cap. Each bad row gets a reason in the skipped-rows download; good rows still import.
5. Approval when the list is over the number's daily messaging limit, or the template was paused by Meta since it was chosen: refused with a plain sentence, nothing snapshotted.

---

### Task 1: Schema 0007 and shared WhatsApp rules

**Files:** modify `packages/db/src/schema/{meta,posts}.ts`; create `packages/db/src/schema/whatsapp.ts`; create `packages/shared/src/whatsapp.ts`, `packages/shared/src/schemas/whatsapp.ts`; modify `packages/shared/src/{limits,guardrails,index}.ts`, `schemas/posts.ts`; tests `packages/shared/test/whatsapp.test.ts`.

**Interfaces (produces):**
- `workspace_accounts.waba_id text` (WhatsApp rows only).
- `contacts(id, workspace_id, phone, name, consent_at date not null, consent_source text not null, import_id, unsubscribed_at, unsubscribe_source check ('stop_reply','manual','meta'), created_at)`, unique `(workspace_id, phone)`.
- `contact_imports(id, workspace_id, uploaded_by, file_name, storage_key, added, updated, already, skipped jsonb [{row, reason}], created_at)`: the original file is kept in storage as the consent record.
- `whatsapp_templates(id, workspace_id, meta_id, name, language, category, status, body, header check ('none','text','image','video'), param_count, synced_at)`, unique `(workspace_id, name, language)`.
- `posts` gains `whatsapp_template_id`, `whatsapp_params text[] default '{}'`, `whatsapp_contacts integer`, `whatsapp_cost_paise integer` (both set at approval).
- `whatsapp_sends(id, post_id on delete cascade, contact_id, phone, status check ('pending','sending','sent','delivered','read','failed','skipped'), wamid unique, error, billable boolean, claimed_at, sent_at, delivered_at, read_at)`, unique `(post_id, contact_id)`, index `(status, post_id)`.
- `POST_PLATFORMS` adds `'whatsapp'`. `addUtm` accepts `'whatsapp'`.
- `normalisePhone(raw: string): string | null` (E.164 or null; handles `9.19876E+11`, spaces, dashes, leading 0, missing `+91`).
- `parseConsentDate(raw: string, today: Date): string | null` (`YYYY-MM-DD`, `DD/MM/YYYY`, `DD-MM-YYYY`; null when invalid or in the future; `MM/DD` is not accepted).
- `WHATSAPP` in `limits.ts`: `{ sendPerTick: 40, importMaxBytes: 5 * 1024 * 1024, importMaxRows: 50_000, paramMaxChars: 200, bodyMaxChars: 1024, stopWords: ['STOP','UNSUBSCRIBE','STOP ALL','CANCEL','OPT OUT'] }`.
- `WHATSAPP_PRICING = { asOf: 'YYYY-MM-DD', source: '<Meta rate card URL>', marketingPaise: { '91': n, default: n } }` in `whatsapp.ts`. **Copy today's marketing rates from Meta's published rate card** (India, and use the highest listed rate as `default`); write the date and URL. Do not guess numbers.
- `estimateCostPaise(phones: string[]): number` (rate by country calling code, else `default`).
- `checkWhatsappParams(params: string[], paramCount: number): string[]` (plain-sentence issues: wrong count, empty, newline or tab, more than 4 spaces in a row, over `paramMaxChars`, filled body over `bodyMaxChars`).
- Types `WhatsappTemplateView`, `ContactSummary {subscribed, unsubscribed, lastImport}`, `ImportResult {added, updated, already, skipped: number}`, `WhatsappEstimate {contacts, costPaise, dailyLimit: number | null, warnings: string[]}`, `WhatsappResults {contacts, sent, delivered, read, failed, skipped, costPaise}`; `PostSummary.whatsapp: WhatsappResults | null`.

- [ ] **Step 1: Failing tests** in `whatsapp.test.ts`: each Review Focus 4 number form normalises (`'98765 43210'`, `'09876543210'`, `'+91-98765-43210'`, `'9.19876543210E+11'` → `'+919876543210'`; `'12345'` → null); dates (`'31/12/2025'` ok, `'2025-12-31'` ok, `'12/31/2025'` null, tomorrow null); `estimateCostPaise` sums per country; each `checkWhatsappParams` issue.
- [ ] **Step 2:** `pnpm test` → fail.
- [ ] **Step 3:** Implement; `pnpm db:generate` for `0007`; check the snapshot `prevId` chain points at `0006`.
- [ ] **Step 4:** `pnpm db:migrate`, `pnpm test`, `pnpm typecheck`, `pnpm lint` pass.

### Task 2: Contacts import and templates (API)

**Files:** create `apps/api/src/whatsapp/{routes,contacts,templates}.ts`; modify `apps/api/src/meta/{discover,routes}.ts` (carry `wabaId` for WhatsApp assets and store it on assign), `app.ts`; test `apps/api/test/whatsapp-contacts.int.test.ts`.

**Interfaces (produces), all under `/api/workspaces/:slug`:**
- `GET /contacts/summary → ContactSummary`.
- `POST /contacts/imports` (multipart, one `.csv`, `brand.settings`) → `ImportResult`. Headers matched case- and space-insensitively: `phone`, `name`, `consent date`, `consent source`. Rows: invalid number → "Not a phone number"; no or bad consent date → "No consent date"; duplicate in file → "Listed twice in this file"; unsubscribed contact → "Unsubscribed; not added back". Existing subscribed contact → `already` (name updated if given). File stored as `imports/<workspaceId>/<importId>.csv`. Audit `contacts.import` with the counts.
- `GET /contacts/imports/:id/skipped.csv` → `row,reason` (no other columns from the file).
- `POST /contacts/unsubscribe {phone}` (`brand.settings`) → `{ok}`; audit `contacts.unsubscribe`.
- `GET /whatsapp/templates → WhatsappTemplateView[]`; `POST /whatsapp/templates/sync` (`brand.settings`, 10 per hour per brand) reads `GET {waba_id}/message_templates?fields=id,name,language,status,category,components` with a live system-user token and upserts; templates gone from Meta are marked `DELETED`. No `waba_id` → 409 "Assign the WhatsApp number again in Owner tools."

- [ ] **Step 1: Failing tests:** a CSV containing every Review Focus 4 case gives exact counts and reasons; the stored file exists; a re-import is all `already`; an unsubscribed number is never re-added; 5 MB+1 and 50,001 rows → 413/400 with plain messages; creator → 403, other brand → 404; template sync against the Graph stub stores approved and pending templates with `param_count` counted from `{{n}}` in the body.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** `pnpm test:integration` passes.

### Task 3: WhatsApp in a post: estimate, approval, AI blanks

**Files:** modify `apps/api/src/posts/{routes,service}.ts`, `packages/core/src/ai/{prompt,draft}.ts`, `packages/shared/src/schemas/posts.ts`; tests in `apps/api/test/posts.int.test.ts`, `packages/core/test/draft.test.ts`.

**Interfaces:**
- `PATCH /posts/:id` accepts `whatsappTemplateId`, `whatsappParams`; changing either clears approval (existing rule).
- `GET /posts/:id/whatsapp-estimate → WhatsappEstimate`: subscribed contacts now, `estimateCostPaise`, the number's daily limit read live (`GET {phone-id}?fields=messaging_limit_tier,quality_rating`; check the field names against Meta's current docs, and if Meta returns none, `dailyLimit: null` plus a warning), warnings for quality `RED`/`YELLOW`.
- `POST /posts/:id/approve` gains `whatsappContacts: number` (required when the post has WhatsApp). In the approval transaction: template still `APPROVED`, params pass `checkWhatsappParams`, count equals `whatsappContacts` (else 409 `contacts_changed`), count ≤ `dailyLimit` when known (else 409 with "This number can message {limit} people a day; this list has {n}."), then insert one `pending` `whatsapp_sends` row per subscribed contact and set `whatsapp_contacts`/`whatsapp_cost_paise`. Clearing an approval deletes `pending` rows.
- AI draft: when the post has WhatsApp and a template, the prompt includes the template body, and the reply has `whatsapp: string[]` of exactly `param_count`; checked with `checkWhatsappParams`, one retry, then issues. The campaign link in a param gets `addUtm(link, 'whatsapp', campaign)`.
- Results feed the AI: `bestPosts` in the prompt adds the brand's 3 published captions with the highest engagement in the last 90 days (from `post_targets.metrics`), after the hand-picked ones.

- Approval rules by platform: a caption is required only for Instagram and Facebook; WhatsApp needs a template and every blank filled; media is required for Instagram, and for WhatsApp only when the template has a media header (the post's first media item is used, and its kind must match the header).

- [ ] **Step 1: Failing tests:** Review Focus 5 both cases; contacts changed → 409 and no rows; approval snapshots exactly the subscribed contacts; unschedule removes pending rows; a WhatsApp-only post with no caption and no media approves when its template has no media header, and is refused when it has an image header and no image; AI reply with the wrong number of params gets one retry; best posts are picked by engagement.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** unit and integration tests pass.

### Task 4: Sending, webhook and STOP

**Files:** create `packages/core/src/whatsapp/{send,receipts}.ts`, `apps/api/src/webhooks/meta.ts`; modify `apps/worker/src/main.ts`, `apps/api/src/{app,env}.ts`, `.env.example`, `.env.production.example`; tests `packages/core/test/whatsapp-send.int.test.ts`, `apps/api/test/webhook.int.test.ts`.

**Interfaces:**
- `runWhatsappSends(deps) → Promise<number>`, called from the worker tick after publishing. Claims up to `sendPerTick` `pending` rows of approved, live-brand posts whose `scheduled_at ≤ now` (`FOR UPDATE SKIP LOCKED`, set `sending`); skips (`skipped`) contacts unsubscribed since approval; sends `POST {phone-id}/messages` `{messaging_product:'whatsapp', to, type:'template', template:{name, language:{code}, components}}` with body params and, for a media header, `{type:'image'|'video', image|video:{link}}` from a presigned URL valid 6 hours. Success → `sent` + `wamid`. Meta 131050 → failed and contact unsubscribed (`meta`); 131026 and other refusals → failed with a plain reason; 130429/rate limit → back to `pending` and stop this tick; unknown outcome → failed "We couldn't confirm this message went out." The post's `whatsapp` target becomes `published` when no row is `pending`/`sending` and at least one was sent, else `failed` with the existing alert email.
- `runDuePublishes` (Phase 3 engine) never claims a `whatsapp` target; `runWhatsappSends` owns it. Add a test that a post with all three platforms publishes Facebook and Instagram once and leaves WhatsApp to the sender.
- `whatsappResults(db, postIds) → Map<postId, WhatsappResults>` in `packages/core/src/whatsapp/results.ts`, used by `listPosts` and `postDetail` to fill `PostSummary.whatsapp`; `costPaise` = billable delivered rows × `estimateCostPaise` rate for their numbers.
- `GET /api/webhooks/meta`: `hub.mode=subscribe` and `hub.verify_token === META_WEBHOOK_VERIFY_TOKEN` → echo `hub.challenge`, else 403.
- `POST /api/webhooks/meta` (registered in its own Fastify plugin with a content-type parser that keeps the raw `Buffer`, since the signature is over the exact bytes; body limit 1 MB; no session or rate limit): raw body checked with HMAC-SHA256 of `META_APP_SECRET` (timing-safe) → else 401. Routes each change by `metadata.phone_number_id` to the brand. `statuses[]` → `applyReceipt(wamid, status, at, billable)` moving forward only (`sent < delivered < read`; `failed` only from `sent`). `messages[]` whose trimmed, upper-cased text is in `stopWords` → unsubscribe (`stop_reply`) once and send one free-text reply: "You won't get any more messages from {brand}. Reply START to join again." (START is not handled in this phase: say so in `CLAUDE.md` Pending). Other messages are ignored until Phase 5. Always 200 within Meta's time limit; unknown number → 200 and nothing.
- Env: `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` (both optional in dev; when unset the webhook routes return 404).

- [ ] **Step 1: Failing tests** (Graph stub): Review Focus 1 to 3; a list larger than `sendPerTick` finishes over several ticks; rate limit pauses without losing rows; bad signature 401; a replayed STOP sends one confirmation; no log line contains a phone number (capture logs as in `invites.int.test.ts`).
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** all tests pass.

### Task 5: Screens

**Files:** modify `apps/web/src/app/(app)/w/[slug]/{new/NewPostForm,posts/[id]/PostEditor,posts/[id]/Preview,posts/[id]/Results,home/page,settings/page}.tsx`, `components/posts/PostList.tsx`, `lib/posts.ts`; create `settings/{ContactsSection,TemplatesSection}.tsx`, `posts/[id]/WhatsappSection.tsx`; tests `apps/web/test/posts.test.ts`, e2e `apps/web/e2e/whatsapp.spec.ts`; extend `e2e/graph-stub.ts` (templates, messages, phone fields).

- New post: "WhatsApp" joins "Where should it go?" (as in the mockup), disabled with "Connect a WhatsApp number first" when the brand has none.
- Post page: template `Select` (approved only, showing its body with blanks filled live), one field per blank, a phone-style WhatsApp preview, and before approval a box: "Goes to {n} contacts · Est. cost ₹{x}" plus any warnings. Approve sends the count shown.
- Settings: WhatsApp contacts card (count, last import line, "Download skipped rows", "Import CSV", unsubscribe a number) and WhatsApp templates card (name, status in words, "Refresh from Meta"), worded as in `Settings.dc.html`.
- Home and Posts rows: "WhatsApp, {n} contacts · Est. cost ₹{x}"; Results: sent, delivered, read, failed, skipped and estimated cost so far (billable delivered × rate).
- [ ] **Step 1:** Failing unit tests for `formatPaise` and the WhatsApp row line; e2e: Admin imports a CSV and downloads skipped rows; creator makes a WhatsApp post, picks a template, fills blanks; approver sees count and cost, approves; the stub records one send per contact; a stub webhook receipt shows "Delivered"; at 390px no sideways scroll.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm --filter @cap/web build` and the e2e suite pass.

### Task 6: Docs and the gate

**Files:** `CLAUDE.md`, `docs/deploy.md`, `.env.production.example`.

- [ ] `docs/deploy.md`: set `META_APP_SECRET` and `META_WEBHOOK_VERIFY_TOKEN`; in the Meta app add the webhook `https://<APP_DOMAIN>/api/webhooks/meta` subscribed to `messages`; subscribe each brand's WABA (`POST {waba-id}/subscribed_apps`); re-assign WhatsApp numbers in Owner tools so `waba_id` is stored; check the rates file date.
- [ ] Phase 4 gate (new section): with a real brand and two team phones as the only contacts (imported by CSV with consent dates), send one approved template post; both phones receive it once; Results shows delivered and read; replying STOP from one unsubscribes it and it gets one confirmation; a second post skips it. Record in `docs/progress.md`.
- [ ] `CLAUDE.md`: Status row for Phase 4, Screens, migrations `0000–0007`, the WhatsApp invariants above, Pending (START re-subscribe, Inbox threads in Phase 5, rates file needs updating when Meta changes prices).
