# LinkedIn Posting (later phase)

> **On hold (decided 2026-12-03).** For now only Instagram and Facebook posting is built. Do not
> implement this plan until the user says so; when they do, check it against `main` first, since
> the code may have moved on, and check LinkedIn's current API docs (Task 0), since LinkedIn
> versions its API monthly.

> **Implementer: Codex. Reviewer: Claude.** Follow the tasks in order and tick each step as you
> finish it. The reviewer does not write code; findings come back to you.

## How to work

- Read `CLAUDE.md` first (it applies to every agent), then the spec below.
- Create branch `linkedin` from `main`. Do not commit, push or merge unless the user asks.
- Test first: write each task's failing tests, run them and see them fail, then implement.
- If the plan is wrong or unclear (including anything Task 0 finds LinkedIn has changed), stop
  and say so in your report. Do not quietly do something else, and do not weaken or delete a test.
- Never print or commit a secret from `.env`. Nothing in the tests may call real LinkedIn: every
  test uses a LinkedIn stub, as the Meta tests use the Graph stub.
- Local setup and e2e ports: `pnpm docker:up`, `pnpm db:migrate`; API 4300 and web 3100 with
  `NEXT_DIST_DIR=.next-e2e`; leave the user's `pnpm dev` on 3000/4000 alone.
- **Migration number:** use the next free number on `main` when you start. The on-hold WhatsApp
  plans name `0007`/`0008`; if you take one of those numbers, say so in your report so those plans
  can be renumbered.
- After each task, report: files changed, the commands you ran with their pass/fail counts,
  anything skipped, and every place you departed from the plan. Then wait for review.

**Goal:** LinkedIn becomes a third place a post can go: a brand's LinkedIn company page gets the post at the scheduled time, under the same single approval, with its own caption, a preview, and results on the Posts screen.

**Architecture:** LinkedIn has no system user, so the Owner connects once with "Sign in with LinkedIn" as a person who is an administrator of the brands' company pages; the access and refresh tokens are stored encrypted in one global `linkedin_connections` row (LinkedIn's equivalent of `meta_connections`), and the worker refreshes the access token before it expires. Company pages are assigned to brands in Owner tools like Facebook Pages. Publishing, retries, alerts and results reuse the Phase 3 engine and the `refreshMetrics` job with a LinkedIn sender and reader in `@cap/core`.

**Tech Stack:** unchanged. LinkedIn's REST API (`https://api.linkedin.com/rest/…`) over `fetch`, headers `LinkedIn-Version: <YYYYMM>` and `X-Restli-Protocol-Version: 2.0.0`.

**Spec:** the project brief (Overview: "LinkedIn follows in a later phase because of its stricter API rules"; Per platform → LinkedIn: "Separate API approval process"; Out of scope for now) and `CLAUDE.md` (Decisions → Scope now, Approval, Reliability; the Posts screen and post results). LinkedIn references: Posts API https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api, Community Management API https://developer.linkedin.com/product-catalog/marketing/community-management-api, refresh tokens https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens.

## Global Constraints

- Only company pages (organizations) are posted to, never a person's own profile.
- Nothing publishes without the post's one approval; LinkedIn is one more target of the same post.
- LinkedIn tokens are stored only AES-256-GCM encrypted with `TOKEN_ENC_KEY` (same `iv:tag:ct` format as the Meta token), never returned by any API, never logged. This is the one deliberate exception to "tokens are fetched live": LinkedIn offers no other way. `GET /linkedin/connection` returns only `{connected, name, connectedAt, refreshExpiresAt}`.
- A publish whose outcome is unknown is marked failed and never resent (LinkedIn has no idempotency key). A target that has the post is never sent to again. Retries 1, 5, 15 minutes as Phase 3.
- Text sent to LinkedIn is escaped for its "little text" format, so what the approver saw is what appears; hashtags are written as `#tag` in the caption and the brand and campaign tags are kept first (same `trimHashtags`, limit 5).
- LinkedIn caption ≤ 3000 characters; image ≤ 20; video one per post. Limits in `packages/shared/src/limits.ts` under `LINKEDIN`.
- LinkedIn errors map to the same kinds as Graph errors (auth / permission / rate_limit / other) and plain sentences; LinkedIn's own text is never shown.
- Only the Owner connects or removes LinkedIn and assigns pages (`accounts.connect`).
- Plain English, one main button per screen, shadcn `Select`, touch targets ≥ 44px, controls disabled until `useHydrated()`. No commits unless the user asks.

## Review Focus

1. Token expiry: the access token lasts 60 days and the refresh token a year from the first sign-in, and refreshing does not extend the year. The worker refreshes 7 days before the access token expires; the Owner is emailed 30, 7 and 1 day before the refresh token expires ("Sign in with LinkedIn again in Owner tools"). A post due with no working token fails with that sentence, the team is alerted, and it is not retried automatically.
2. Captions with LinkedIn's reserved characters (`( ) [ ] { } < > @ # * _ ~ | \`): "50% off (today only) @ our store #Diwali" appears exactly so on the page, with `#Diwali` as a hashtag.
3. A video still processing at post time: the sender waits for LinkedIn to report it ready (checking every 10 s for up to 10 minutes) before creating the post; past that, the target fails with "LinkedIn is still processing the video. Try again in a few minutes." and is retried by the normal schedule, re-using the already uploaded video.
4. The person who connected LinkedIn stops being an administrator of a brand's page: Check connection and publishing say "We can't post to this LinkedIn page any more. Ask its admin to add {name} as a page admin, or sign in again."; other brands carry on.
5. The create-post call times out: the target is failed with "We couldn't confirm this went out. Check the page before retrying." and never resent; Retry by hand stays available, as for Meta.

---

### Task 0: LinkedIn app and API check (user-owned, before any code)

- [ ] The user creates a LinkedIn developer app, owned by the company's own LinkedIn page, and requests the **Community Management API** product (LinkedIn vets the business; it may require this product to be the only one on the app). Note the access tier granted (Development or Standard) and whether that tier allows posting to the brands' pages.
- [ ] Add the redirect URL `https://<APP_DOMAIN>/api/linkedin/callback` (and `http://localhost:3000/api/linkedin/callback` for dev). Scopes: `w_organization_social`, `r_organization_social`, `rw_organization_admin`.
- [ ] Confirm the app gets programmatic refresh tokens; if not, Review Focus 1 becomes "sign in again every 60 days" and the reminders move to the access token. Report it.
- [ ] The implementer reads the current versions of the three docs above and the Images, Videos, Organization Access Control and Share Statistics docs, and writes in the report: the current `LinkedIn-Version` value, the post-creation body, the statistics fields, and anything that differs from this plan.

### Task 1: Schema, shared rules and the LinkedIn client

**Files:** modify `packages/db/src/schema/{meta,posts}.ts`; create `packages/db/src/schema/linkedin.ts`; modify `packages/shared/src/{limits,guardrails}.ts`, `schemas/posts.ts`, `schemas/accounts.ts`; create `packages/core/src/linkedin/{client,errors,text}.ts`; tests `packages/shared/test/guardrails.test.ts`, `packages/core/test/linkedin-text.test.ts`, `packages/core/test/linkedin-client.test.ts`.

**Interfaces (produces):**
- `linkedin_connections(id, member_urn, name, access_enc, access_expires_at, refresh_enc, refresh_expires_at, connected_at)`: at most one row.
- `workspace_accounts.platform` check gains `'linkedin'` (`external_id` = organization URN `urn:li:organization:<id>`).
- `posts.linkedin_caption text not null default ''`; `POST_PLATFORMS = ['instagram', 'facebook', 'linkedin']`; `addUtm(link, 'linkedin', campaign)`.
- `LINKEDIN = { captionMax: 3000, imagesMax: 20, refreshBeforeDays: 7, warnDays: [30, 7, 1], videoWaitSeconds: 600, videoPollSeconds: 10 }`.
- `escapeLittleText(text: string): string` escapes every reserved character with `\`, then turns each `#word` that is a hashtag back into a hashtag (`{hashtag|\#|word}`, as LinkedIn's docs specify for the version Task 0 recorded).
- `createLinkedinClient({baseUrl, version, fetch?}) → { get, post, put, upload }` with `Authorization: Bearer`, the two headers, 30 s timeout; throws `LinkedinError {kind: 'auth'|'permission'|'rate_limit'|'other'|'unknown', status}` (`unknown` = timeout or network failure after the request was sent). The created post's URN is read from the `x-restli-id` response header.
- Env: `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_API_VERSION` (`YYYYMM`), `LINKEDIN_BASE_URL` (default `https://api.linkedin.com`; tests point it at the stub). All optional: without them LinkedIn is hidden everywhere.

- [ ] **Step 1: Failing tests:** Review Focus 2 exactly; an emoji and a URL pass unchanged; hashtag trim keeps brand then campaign tags; client maps 401 → auth, 403 → permission, 429 → rate_limit, timeout → unknown.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement; generate the migration; check the `prevId` chain. **Step 4:** `pnpm test`, `pnpm typecheck`, `pnpm lint` pass.

### Task 2: Connect LinkedIn, assign pages, check connection

**Files:** create `apps/api/src/linkedin/{routes,oauth,connection,discover,check}.ts`; modify `apps/api/src/meta/routes.ts` (assignment accepts `linkedin` accounts), `apps/api/src/meta/check.ts` (adds the LinkedIn result), `app.ts`, `env.ts`; create `packages/core/src/linkedin/token.ts`; test `apps/api/test/linkedin.int.test.ts` with a stub `apps/api/test/linkedin-stub.ts`.

**Interfaces (produces):**
- `GET /api/linkedin/connect` (Owner): redirects to LinkedIn's authorization URL with the three scopes and a random `state`, kept only as a sha256 hash in an HttpOnly, SameSite=Lax cookie that lives 10 minutes.
- `GET /api/linkedin/callback?code&state` (Owner): state must match the cookie (else "That sign-in link has expired. Try again." and nothing stored); exchanges the code, reads the member's name, stores the encrypted tokens (replacing any earlier row), audits `linkedin.connect`, redirects to `/owner`. `DELETE /api/linkedin/connection` (Owner) removes it; audit `linkedin.disconnect`.
- `GET /api/linkedin/connection` → `{connected, name, connectedAt, refreshExpiresAt}`.
- `linkedinToken(deps) → {ok: true, token} | {ok: false, reason: 'none' | 'expired'}` in core: decrypts, refreshes when `access_expires_at` is within `refreshBeforeDays` (under a row lock so two processes never refresh at once), stores the new token.
- `discoverLinkedinPages(deps)` → `organizationAcls` with role `ADMINISTRATOR`, state `APPROVED`, plus each organization's name; shown in Owner tools beside the Meta accounts with the same "assigned to {brand}" rules.
- Check connection for LinkedIn: token works, the member still administers the page, and an image upload can be started for it (no post is created). Ok message "Ready to post"; Review Focus 4 message otherwise.

- [ ] **Step 1: Failing tests:** state mismatch stores nothing; tokens are stored encrypted and appear in no response or log line; refresh happens once under concurrency; a creator or admin calling connect → 403; Review Focus 4; check never creates a post (stub counts).
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** `pnpm test:integration` passes.

### Task 3: Publishing, results and token reminders

**Files:** create `packages/core/src/publish/linkedin.ts`, `packages/core/src/linkedin/metrics.ts`; modify `packages/core/src/publish/engine.ts`, `packages/core/src/metrics.ts`, `apps/worker/src/main.ts`, `apps/worker/src/templates/alert.ts`; tests `packages/core/test/publish-linkedin.int.test.ts`, `packages/core/test/metrics.int.test.ts`.

**Interfaces:**
- `publishLinkedin(client, token, {orgUrn, caption, media}) → {externalId, permalink}`: images via the Images API (initialize upload with the organization as owner, PUT the bytes from storage, use the image URN; 2+ images become a multi-image post with alt text); video via the Videos API (initialize, upload parts, finalize, then wait per Review Focus 3, keeping the video URN on `post_targets.container_id` so a retry re-uses it); then create the post (`author` org URN, escaped `commentary`, `visibility: PUBLIC`, main feed, `lifecycleState: PUBLISHED`). `permalink` = `https://www.linkedin.com/feed/update/<post URN>/`.
- The engine sends `linkedin` targets through `publishLinkedin` with `linkedinToken`; `reason: 'expired'` or `kind: 'auth'` → permanent failure with Review Focus 1's sentence and the existing alert; `unknown` → Review Focus 5.
- `readLinkedinMetrics(client, token, orgUrn, postUrn) → PostMetrics`: from the organization share statistics for that post: `reach` = unique impressions, `likes`, `comments`, `shares`, `clicks`; `saves` null. `refreshMetrics` includes LinkedIn targets.
- Worker: once a day, emails the Owner the Review Focus 1 reminder on each of the `warnDays` (kind `alert`, link `/owner`).

- [ ] **Step 1: Failing tests** (stub): one image, three images, a video that is ready after two checks, Review Focus 1, 3 and 5; a post to Facebook, Instagram and LinkedIn where LinkedIn fails leaves the other two published and never resent; metrics are stored and summed by `sumMetrics`; reminders go out once per warn day.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** unit and integration tests pass.

### Task 4: AI drafts and screens

**Files:** modify `packages/core/src/ai/{prompt,draft}.ts` and its saved-reply tests; `apps/web/src/app/(app)/w/[slug]/new/NewPostForm.tsx`, `posts/[id]/{PostEditor,Preview,Results}.tsx`, `calendar/MonthGrid.tsx`, `apps/web/src/app/(app)/owner/…` (Connect LinkedIn card, page assignment), `settings/page.tsx`, `lib/posts.ts`; e2e `apps/web/e2e/linkedin.spec.ts`; e2e global setup starts the LinkedIn stub and points the API at it.

- AI: when the post includes LinkedIn, the draft adds `linkedin: {caption}` written for a professional audience, within `captionMax`, ending with the hashtags; guardrails and the one retry as for the other platforms.
- New post: "LinkedIn" joins "Where should it go?" when the brand has a LinkedIn page assigned; otherwise it is not shown.
- Post page: "LinkedIn caption" field with its character count, a LinkedIn preview (company name, text with "…see more" after about 210 characters, the image or video), and LinkedIn in Results with "Open on LinkedIn".
- Owner tools: a "LinkedIn" card: "Sign in with LinkedIn" (main button when not connected), the connected person's name, "Sign-in ends on {date}", "Disconnect"; LinkedIn pages listed for assignment like Facebook Pages. Settings → Connected accounts shows "LinkedIn page · {name}".
- [ ] **Step 1: Failing tests:** AI saved reply with a LinkedIn caption over 3000 characters gets one retry; e2e: Owner connects through the stub sign-in, assigns a page, Check connection shows "Ready to post"; a creator makes a post for Instagram and LinkedIn, it is approved, the worker posts it to both through the stubs, and Posts shows LinkedIn results; at 390px no sideways scroll.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm --filter @cap/web build` and the e2e suite pass.

### Task 5: Docs and the gate

**Files:** `CLAUDE.md`, `docs/deploy.md`, `.env.example`, `.env.production.example`.

- [ ] `docs/deploy.md`: the LinkedIn variables, the redirect URL, signing in from Owner tools, and the yearly sign-in reminder.
- [ ] Gate: on a real brand's LinkedIn page, Check connection shows "Ready to post"; one approved post with an image and one with a video go out at their times; Results shows numbers within a few hours. Record in `docs/progress.md`.
- [ ] `CLAUDE.md`: Status row, Screens, migrations list, LinkedIn invariants (stored encrypted tokens and why, refresh rules, escaping), Pending (anything Task 0 found).
