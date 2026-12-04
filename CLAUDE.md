# CLAUDE.md

Guidance for AI coding agents working in this repo, on any machine. Read it fully before starting.
It holds the product decisions, what has been built, how the system is shaped, and what is pending.

The full product brief (approved 2026-12-01) is the Claude Doc "Campaign Auto-Posting Platform –
Project Brief": https://claude.ai/artifact/C3v1Df5APmJn9nHQgKLaPN. When the brief and this file
disagree, the brief wins; update this file. The Phase 0 screen mockups are in `docs/mockups/`
(canvas: https://claude.ai/artifact/H1A3DZZbrS4Cpjo3mSfAa7).

Code is hosted at https://github.com/srinivasgunnam-nicedigitals/campaign-autopost (`origin`,
branch `main`). Push here — not to GitLab, and not to the aivastra repo.

---

## What this is

An internal web dashboard for our team, posting for **several brands we manage**. Per post:
a creator uploads media, AI drafts captions and hashtags in the brand's voice, an approver
signs off, and the worker publishes to Instagram, Facebook and WhatsApp at the scheduled time.
Nothing is published until an approver says yes. Target: upload to scheduled post in about
two minutes, for a non-technical person.

It is a **standalone product**: its own repo, database, storage, queue and logins. It shares no
code, data or accounts with aivastra (a different product by the same team). Never import from,
copy into, or plan inside aivastra. Since 2026-12-04 it runs at `scheduler.aivastra.com` on a
CloudPanel VPS shared with other sites, but not with the main aivastra app (see Hosting).
One exception, decided by the user on 2026-12-04: production email goes through aivastra's
Resend account over SMTP (`smtps://resend:<key>@smtp.resend.com:465`, from
`noreply@aivastra.com`), using the same API key as app.aivastra.com. No code is shared. If
aivastra rotates that key, update `SMTP_URL` on this server too; a key of its own (sending only,
limited to aivastra.com) would let either app rotate without breaking the other.

## Decisions (do not re-open without the user)

| Area | Decision |
|---|---|
| Scope now | **Only Instagram and Facebook posting is built for now** (decided 2026-12-03). WhatsApp (Phases 4 and 5) and LinkedIn come in later phases: they may be planned, but are not implemented until the user says so. |
| Tenancy | One **workspace per brand**. A person can belong to several and switches with a brand switcher on every screen. Every query is scoped to the current workspace. Outside companies signing up is out of scope, but don't design it out. |
| Roles | Per workspace: Creator (upload, edit), Approver (approve, schedule), Admin (brand settings; can also create, approve and schedule). Above all brands: Owner, the one super admin (creates workspaces, connects Meta accounts, and alone invites people and decides which brands each gets and with what role). Decided 2026-12-03 (`docs/superpowers/specs/2026-12-03-people-access-design.md`). |
| Approval | A creator cannot approve their own post unless the Owner allows it for that workspace. One approval covers every platform in the post. Editing after approval sends it back for approval. WhatsApp sends show an estimated cost before approval. Audit trail of who approved what. |
| Stack | All TypeScript. Next.js + shadcn/ui dashboard, Fastify API, BullMQ on Redis worker, Postgres 16, MinIO (S3-compatible, must give temporary public links Instagram can fetch). |
| Hosting | Changed by the user 2026-12-04 (`docs/superpowers/specs/2026-12-04-production-deploy-design.md`): `https://scheduler.aivastra.com` on a CloudPanel VPS shared with other sites (not the main aivastra app). The domain is proxied by Cloudflare (kept on 2026-12-04 to hide the shared server's IP; videos capped at 95 MB under Cloudflare's 100 MB upload limit). CloudPanel's Nginx does HTTPS and proxies to Docker Compose on 127.0.0.1 only; media is served under the same domain (`/cap-media/`), no `media.` host. GitHub Actions checks, builds the images to GHCR and deploys over SSH on every push to `main`; the server never builds. Nightly backups copied off the VPS. |
| Logins | Email + password built into our backend. People join by email invite, sent by the Owner only. |
| AI | Built from scratch in TypeScript (Phase 2); no prior module exists (an "existing Python AI module" in early drafts never existed). Claude, Gemini or OpenAI behind one setting. English only. Never publishes on its own. Returns: summary of what it sees, per-platform copy, two alternative captions for the approver to pick, list of issues. Drafts write for search and reach: searchable words in the first line, caption and alt text; specific hashtags (generic ones dropped); the brand's last 10 captions and their hashtags are shown so openings and tag sets vary; engagement bait is flagged. |
| Guardrails | Hashtags trimmed to Instagram's limit (5) keeping brand + campaign tags; caption/hook length limits; banned words and risky claims flagged; creative-vs-brief mismatch flagged; one automatic AI retry, the rest to the human. Generic hashtags are dropped; repeated Instagram openings and engagement bait are flagged and retried. A web address in an Instagram caption or alternative is flagged and retried. |
| A/B | No split testing (organic posts can't be split through the API). Alternatives are a choice for the approver. |
| Clicks | Meta insights + UTM tags added to campaign links. No link shortener. |
| Meta access | Standard Access (no App Review) for assets in our Business portfolio or shared with our system user. Fallback if a brand fails: move the brand's assets into our portfolio. Long-lived **system-user token**, encrypted at rest, daily health check. Page tokens are **never stored** — fetched live from the system-user token when needed. |
| WhatsApp | Each brand: its own number (never one used by another product), templates, opt-in list, Meta payment method. Contacts imported by CSV (phone, name, consent date, consent source); rows without consent date rejected; numbers normalised to E.164; each import kept as the consent record. |
| Inbox | Per brand. Replies arrive via Meta webhook (verify signature) as threads; unread count on Home. Free text inside the 24-hour window, approved template after. Assign + mark done. STOP unsubscribes automatically and confirms. No IG/FB comments or DMs yet. |
| Reliability | A missed post is retried and the team alerted, never silently dropped. Limits kept in one settings file; read live limits from the API where Meta exposes them. |

## Screens (dark theme, approved 2026-12-03)

The app is dark only. The target is the "Mix of 1–5 · every screen" page of the design canvas
(https://claude.ai/artifact/AMiYhuQ7jzEexK68DErX7c); `docs/mockups/` is the older light design,
still useful for what each screen holds.

Home, New post, Review (one post at a time beside its queue, `?post=<id>`), Posts (board of stages,
or a list; each post's page is `/w/<slug>/posts/<id>`, and old `/review/<id>` links redirect),
Calendar (week by default, `?month=` for a month; drag to move), Inbox (page kept, left out of the
menu while WhatsApp is on hold), Settings (+ People and Owner tools, Owner only). Ctrl/⌘ K opens
"Search or jump to". Plain words on screen ("Post time", not "cron"); one main button per screen;
AI warnings as plain sentences; cancel or undo until a post goes live; works on laptop and phone
(below 820px the menu folds into a top bar with the brand, search and a Menu button); touch targets ≥ 44px. Colours are the tokens in
`apps/web/src/app/globals.css` (page `#0B0B0F`, surface `#13131A`, accent `#2563EB`, text
`#EDEDF0`, muted `#A1A1AA`) — use the token classes, not hex values; text ≥ 4.5:1. Fonts Inter and
Space Grotesk (headings), self-hosted via `next/font`. Never a raw `<select>` — use shadcn
`Select`.

---

## Status (update this section at the end of every phase)

| Phase | What | Status |
|---|---|---|
| 0 | Mockups of the six screens | Done 2026-12-01 (`docs/mockups/`) |
| 1 | Foundations: logins, invites, workspaces and roles, audit log, Meta connection + per-brand account assignment + "Check connection", dashboard shell, Settings, Owner tools, production deploy | **Code merged to `main` 2026-12-01** (`a987bd8`). **Gate still open** — see Pending |
| 2 | AI drafts (captions, hashtags, alternatives, issues, guardrails) | **Code complete 2026-12-03**, merged to `main`. Never run against a live AI provider |
| 3 | Publishing FB + IG, calendar, retries + alerts | **Code complete 2026-12-03** and merged to `main`. Never published to real Meta accounts: gate is `docs/deploy.md` section 10 |
| 4 | WhatsApp campaigns, CSV contacts, cost estimate, WhatsApp results | **On hold** (2026-12-03): planned in `docs/superpowers/plans/2026-12-03-phase-4-whatsapp-campaigns.md`; do not implement until the user says so |
| 5 | WhatsApp inbox | **On hold** (2026-12-03): planned in `docs/superpowers/plans/2026-12-03-phase-5-whatsapp-inbox.md`; do not implement until the user says so |
| Later | LinkedIn company-page posting: **on hold** (2026-12-03), planned in `docs/superpowers/plans/2026-12-03-linkedin-posting.md`; do not implement until the user says so. Also later: best-time hints, more languages, contact signup page | — |

Phase 1 plan (with Global Constraints and Review Focus): `docs/superpowers/plans/2026-12-01-phase-1-foundations.md`.
It was executed task by task with an implementer + reviewer per task and a final whole-branch review.
Production has been live at https://scheduler.aivastra.com since 2026-12-04, deployed from GitHub on
every push to `main`. The Owner account exists, and invite email and AI drafts (OpenAI) are switched on.
Still placeholders on the server: `META_BUSINESS_ID` and `BACKUP_REMOTE`, so the nightly backup
fails until it is set (`docs/deploy.md` step 6).

Home, New post, Review (list and post page), Calendar and the brand voice and campaign parts of
Settings are built. Inbox still shows its "arrives in Phase 5" placeholder.
Phases 2 and 3 plan: `docs/superpowers/plans/2026-12-03-phase-2-3-posts-ai-publishing.md`.

## Pending

### A. User-owned — closes the Phase 1 gate (needs the real VPS and Meta)
1. **Meta setup (plan Task 0):** in our Meta Business portfolio create a system user, give it the
   launch brand's Facebook Page and Instagram account (WhatsApp is on hold, see Decisions → Scope now), generate a
   long-lived token with the needed permissions. Note the Business portfolio id (`META_BUSINESS_ID`).
2. **Deploy** per `docs/deploy.md` steps 1–5: the `deploy` user and folder, GHCR login on the
   server, `.env.production`, the CloudPanel site, certificate and vhost
   (`infra/nginx/scheduler.aivastra.com.conf`), the GitHub `production` environment, then a push
   to `main`, then create the Owner.
3. **Gate:** Owner and one invited Admin can log in; launch brand exists with its Facebook Page and
   Instagram account assigned; **Check connection shows "Ready to post" for Facebook and
   Instagram**, with nothing published (WhatsApp is not part of the gate while it is on hold); one nightly backup has landed off the VPS. Confirm with a
   real brand that Standard Access is enough (if not: move assets into our portfolio) and that
   the Instagram check is fine with its test image being deleted right after the container is
   created. Record the result in `docs/progress.md` (create it; dated, newest first).

### B. Phases 2 and 3: still open
- Reach-friendly drafts built 2026-12-03 (branch `reach-drafts`); whether reach improves is judged from post results over a few weeks.
- Add the AI provider and key (`docs/deploy.md`, "Turning on AI drafts") and check a real draft.
  `AI_MODEL` is required for Gemini and OpenAI; Claude has a default.
- Run the publishing gate on real accounts (`docs/deploy.md` section 10). Instagram must be able to
  fetch media from `https://scheduler.aivastra.com/cap-media/...`, so this needs the VPS.
- Not built: daily token health check; reading Meta's live publishing limit; audio transcripts;
  UI for archiving a brand.
- Post results: built 2026-12-03 on branch `posts-analytics`. The worker reads each published post's numbers from Meta (`refreshMetrics`, every 10 min for posts whose numbers are over 3 h old, for 30 days; settings in `METRICS` in `limits.ts`) into `post_targets.metrics/metrics_at/permalink`. Never checked against live Meta: the insight metric names (`METRICS.facebookInsights`/`instagramInsights`) may need changing when the gate runs; if Meta refuses them, likes/comments/shares still show and reach shows as missing. Link clicks on campaign URLs (UTM) are not read yet.
- People access (Owner-only People screen): built 2026-12-03 on branch `people-access`. There is
  no way to delete or disable an account (taking every brand away is the closest), no way to turn
  Owner access on or off from the screen (a new Owner comes from `owner:create`), and no
  password reset.
- Known limits: two people editing one post at once is last-save-wins; a draft stays "pending" if
  the worker dies while writing it (editing the post clears it); once one platform has a post, it
  can no longer be edited or unscheduled, even if the other is still waiting; videos could not be
  tried end to end locally (no ffmpeg on the dev machine).

### C. Deferred backlog from Phase 1 reviews (fix when touching the area; none block)
- **API/db:** `connectedAt` is read from the newest `meta.connect` audit row — prefer a `connected_at` column; no FK on `audit_log.workspace_id` (deliberate: audit outlives brands — comment it); `invites.workspace_id` and `invites.role` are unused since migration 0005 (drop them in a later one); no indexes on FK columns (`members.user_id`, `workspace_accounts.workspace_id`, `audit_log.workspace_id`); no-op workspace/role updates still write audit rows; `createWorkspace` loads all slugs; `/api/me` filters non-owner workspaces in JS not SQL; zod issue text and some framework 4xx (404/413/415) messages aren't fully plain English; account check isn't audited; owner page runs live Meta discovery on every load; archived brands are inconsistent (hidden in `/api/me`, reachable by guard, still shown as holders in `/meta/assets`); `PUT /workspaces/:slug/accounts` refuses the whole set if any chosen Page lost access; same-brand concurrent assign says "another brand"; `serverApi` `res.text()` outside try; API binds 0.0.0.0 in dev (add a `HOST` env).
- **Web:** stale-cookie redirect to `/login` drops the `next` path; existing-but-logged-out invitee fills the form before getting the "log in first" 409; Assign accounts Save silently drops accounts discovery no longer lists; settings page fetches `GET /workspaces/:slug` twice; a few hard-coded hex colours/inline styles (`LoadError`, `global-error`, link colours); `autocomplete="new-password"` would better stop Chrome offering to save the Meta key; two TypeScript versions in `apps/web` (5.9 for `next build`, 7 for typecheck).
- **Tests:** several API/meta integration tests are order-dependent; Owner "Create your first brand" empty state has no browser test; API-down boundary UI covered only by the opt-in e2e; e2e reruns pressure the login/invite rate limits; e2e overwrites the dev DB's Meta connection permanently; `owner:create` test users never retired.
- **Infra:** apk packages (rclone, supercronic) in the backup image unversioned; Chainguard digest pins may stop being pullable (re-pin steps in `docs/deploy.md`); runtime images carry dev deps (tsx runs TS source) and web uses `next start` not standalone; full restore leaves objects newer than the backup; `SMTP_URL` password must be URL-encoded.

### D. Next for an agent
The work now is Instagram and Facebook only: closing the Phase 1 to 3 gates above and the backlog.
The WhatsApp plans (Phases 4 and 5) are on hold: do not start them, and do not add WhatsApp or
LinkedIn code, until the user says so. The LinkedIn plan is written and on hold too.

---

## Architecture

```
apps/api       Fastify 5 + fastify-type-provider-zod. Auth, workspaces, invites, Meta. Port 4400.
apps/worker    Publishes due posts (polls Postgres every 30 s), AI drafts and email (BullMQ).
apps/web       Next.js 15 App Router + Tailwind + shadcn/ui. Port 3400. Proxies /api/* to the API.
packages/core  Server code the API and worker share: Graph client, storage, AI providers, publishing.
packages/db    Drizzle ORM schema + migrations (postgres.js). `@cap/db/testing` → withTestDb().
packages/shared  Zod schemas and the role matrix `can(actor, action)`, shared by api and web.
infra/         Dev + prod compose, deploy.sh, the Nginx vhost for CloudPanel, backup image/script/cron.
.github/       deploy.yml: check → build images to GHCR → deploy over SSH, on push to main.
docs/          deploy.md, mockups, plans.
```
All packages are scoped `@cap/*`. Node ≥ 22, ESM only, TypeScript strict (root TS 7), pnpm only.

**Key behaviours and invariants (do not break):**
- **Workspace isolation:** `requireWorkspace(action?)` resolves membership fresh on every request (no cache). A missing brand and a brand you're not in both return the same **404** — never 403. Every workspace-scoped query filters by `workspaceId`. The web resolves membership from `/api/me` and calls `notFound()`.
- **Roles:** `can({isOwner, role}, action)` in `packages/shared/src/roles.ts`. Actions: `post.create`, `post.approve`, `post.schedule`, `brand.settings`, `team.manage`, `accounts.connect`, `workspace.create`, `workspace.selfApproval`. creator → post.create; approver → + approve, schedule; admin → + brand.settings; Owner → everything (`team.manage` belongs to no role). The web mirrors `can()` to hide controls; the API is the authority.
- **People:** every `/api/people*` route is Owner only. Access changes lock the user row, write one
  audit row per brand affected, and apply on the person's next request. Archived brands are never
  offered, granted or removed.
- **Publishing never double-posts:** only `approved` posts of live brands are claimed, under a row
  lock. If the outcome of a send is unknown it is marked failed and never resent automatically. A
  platform that has the post is never sent to again. Retries: 1, 5 and 15 minutes.
- **Approval:** approving sends back the `updatedAt` the approver saw (409 `post_changed` if
  stale). Any change to content or media of an approved post clears the approval.
- **Limits** (hashtags, lengths, retries) live in `packages/shared/src/limits.ts`.
- **Audit:** every Admin/Owner mutation calls `recordAudit(tx, …)` inside the same transaction; if the audit insert fails the mutation rolls back. `audit_log` is append-only via a trigger.
- **Sessions:** random token in an HttpOnly, SameSite=Lax (Secure in production) `sid` cookie that lives 400 days; the DB stores only its sha256 hash. The server-side `expires_at` (30 days, slid at most hourly on use) is the **only** authority. Logout deletes the row and clears the cookie.
- **Login limits:** 10 per 15 min per IP+email and 50 per 15 min per IP. Invite routes 20 per 15 min per IP. Account check 10 per hour per workspace. `TRUST_PROXY_HOPS` = 0 in dev, **1** in prod (Nginx is the one hop: it takes the client address from Cloudflare's `CF-Connecting-IP` and replaces `X-Forwarded-For` with it).
- **Invites:** sent only by the Owner (People screen); one invite can carry several brands, each with a role (`invite_brands`). `invites.kind` is `owner` or `brands`, and only `owner` can make an Owner. Single-use, 7-day expiry, one open invite per (email, kind) (partial unique index). Inviting an address that has an account adds the brands at once, with no email. Reuse/expiry → "This invite link has expired or was already used". An existing account must be logged in as the invited email to accept (409 `login_required`). Owner invites come only from the CLI (`owner:create`, prints only the link).
- **Secrets never in logs:** pino redacts password/token/accessToken/authorization/cookie/*.secret (nested too); a request serializer redacts `/invites/<token>`; 500 logs go through `safeError()` (SQL text + PG code/constraint/table, never bound params); the worker logs only the recipient's domain; Next dev request logging is off; the site's Nginx access log is off (`access_log off` in the vhost); `/invite/*` and `/login` send `Referrer-Policy: no-referrer`. Never print a credential value — report name, set/unset, length.
- **Meta:** one global `meta_connections` row holds the system-user token, AES-256-GCM encrypted (`iv:tag:ct` base64, key `TOKEN_ENC_KEY`, 32 bytes base64). Never returned by any API. `GET /meta/connection` returns only `{connected, label, connectedAt}`. Assigned accounts live in `workspace_accounts` (an account belongs to at most one brand); Instagram rows keep the non-secret `linked_page_id`. **Page tokens are fetched live** (`GET {page-id}?fields=access_token` with the system token) at check time — a Page without one gets the "permission" message and can't be assigned. Reconnecting (one new system-user token) fixes every brand at once. Graph version from `META_GRAPH_VERSION`; base URL from `META_GRAPH_BASE_URL` (tests point it at a stub). Graph errors map to kinds auth / permission / rate_limit / other → plain sentences; Meta's own text is never forwarded.
- **Check connection never publishes:** Facebook posts `published=false` and deletes it (a failed delete still counts as ok); Instagram creates a media container from a presigned MinIO image and never publishes; WhatsApp reads the number. Result is HTTP 200 `[{platform, ok, message}]` even for a dead token; ok message is "Ready to post".
- **Storage:** MinIO, path-style. Presigned GETs are signed against `S3_PUBLIC_ENDPOINT`, which in prod is the app's own host `https://<APP_DOMAIN>`: links are `/<bucket>/<key>` (bucket `cap-media`), and Nginx passes `/cap-media/` to MinIO with the path and Host unchanged, GET/HEAD only. Never put a prefix such as `/media/` in front that the proxy strips: SigV4 signs the path and Host, so a rewrite breaks every link. The MinIO console and admin API are not exposed.
- **Web specifics:** `API_INTERNAL_URL` is baked in at `next build` (rewrites go into routes-manifest) — pass it as a build arg. Middleware only checks that the `sid` cookie exists; `/login`, `/invite/*`, `/_next`, `/api` and static files are public. The `next` param goes through the `safeNext` open-redirect guard (server and client). Server components call the API through `src/lib/server-api.ts` (server-only, forwards only `sid`, `cache: 'no-store'`, 401 → `/login`, network errors → plain `ApiError`). Error boundaries (`app/error.tsx`, `(app)/error.tsx`, `global-error.tsx`) show "We couldn't load this page" with Try again. Interactive controls stay disabled until hydration (`useHydrated`), and forms POST, so secrets never land in a URL.
- **Migrations are append-only.** Never edit or renumber an existing migration (0000–0006 exist); add a new one with `pnpm db:generate` and check the snapshot `prevId` chain. Prod runs them with the one-shot `migrate` service; the API never migrates on boot.

## Commands

```bash
cp .env.example .env        # fill in; dev values for the local stack are in the comments
pnpm install
pnpm docker:up              # cap-dev: Postgres 127.0.0.1:5532, Redis 6479, MinIO 9200 (console 9201), Mailpit SMTP 1125 / UI http://127.0.0.1:8025
pnpm db:migrate
pnpm dev                    # api :4400, web :3400, worker
pnpm owner:create --email you@company.com   # prints an Owner invite link
```

| Command | What |
|---|---|
| `pnpm test` | unit tests (excludes `*.int.test.ts`) |
| `pnpm test:integration` | integration tests only (`*.int.test.ts`; needs `docker:up`; each file gets a throwaway database) |
| `pnpm lint` | Biome — must show 0 warnings |
| `pnpm typecheck` | all packages |
| `pnpm --filter @cap/web build` | production build of the web app |
| `pnpm --filter @cap/web test:e2e` | Playwright (chromium) |
| `pnpm db:generate` | new migration from schema changes (drizzle-kit; its rename prompt needs a real terminal) |

**Dev ports:** web 3400, API 4400. Aivastra runs on the same machine and its ports are fixed 
(3000, 3010, 4000, 4100, 4200, 4175/4180, 5173-5180, 5432, 6379, 9000/9001): never use them here, 
for dev servers or test runs.

**E2E notes:** use `waitUntil: 'domcontentloaded'`, never `networkidle`. Global setup starts its
own API (pointed at the Graph stub `e2e/graph-stub.ts`) on `E2E_API_PORT` (default 4400) and
refuses if the port is busy — stop any dev API first, or use `E2E_API_PORT=4600` and start the web
dev server with `API_INTERNAL_URL=http://127.0.0.1:4600`. Start the web server yourself; if a
`pnpm dev` is already running, give the test server its own build folder (`NEXT_DIST_DIR=.next-e2e`
on both `next build` and `next start`), or the two servers corrupt each other's `.next`. The e2e API
never gets the `AI_*` settings, so a real AI key in `.env` is never called. Users and
brands are seeded straight into the dev DB (`e2e/seed.ts`) and archived in teardown. The API-down
spec runs only with `E2E_API_DOWN=1`. Repeated runs can trip the login/invite rate limits — wait 15 minutes.

## Production

Everything is in `docs/deploy.md` (server, deploy user, env, CloudPanel vhost, GitHub settings,
first deploy, Owner, backups, restore, releases and rollback, re-pinning images, running the gate).
Facts worth knowing up front:
- **Releases:** `.github/workflows/deploy.yml` on every push to `main`: `check` (lint, typecheck, unit, integration on the dev compose stack) → `build` (web, api, worker, backup images to `ghcr.io/srinivasgunnam-nicedigitals/campaign-autopost/<name>:<sha>`) → `deploy` (environment `production`, one at a time): copies the compose file and `infra/deploy.sh` to `DEPLOY_PATH` over SSH and runs `./deploy.sh <sha>`. A manual run with `tag` = an older SHA rolls back without building. Pushing to `main` deploys to production — treat it as such.
- `infra/deploy.sh <sha>`: pull → data services → `migrate` → `up -d --no-build --remove-orphans` → wait ≤ 5 min for `api`, `web`, `worker` healthy; on failure, logs and restarts the previous `.deployed-tag`. Keeps three releases' images. Never prints settings.
- `infra/docker-compose.prod.yml`: images `${IMAGE_REGISTRY}/<name>:${IMAGE_TAG}`; ports only on 127.0.0.1 (web `WEB_PORT` 3400, api `API_PORT` 4400, MinIO `MINIO_PORT` 9200); Postgres and Redis publish nothing. Containers run non-root; multi-stage images; no secrets in images or build args.
- CloudPanel's Nginx (`infra/nginx/scheduler.aivastra.com.conf`, pasted into the site's vhost): real client IP from `CF-Connecting-IP` for Cloudflare's ranges only, no `global_settings` include, `/api/` → 4400 (110 MB bodies), `/cap-media/` → 9200 (GET/HEAD, Host passed through), `/minio/` → 404, rest → 3400. HSTS, `nosniff`, `X-Frame-Options: DENY` + `frame-ancestors 'none'` (the app sets no frame headers), `access_log off`; it does not set Referrer-Policy (the app does, on `/invite` and `/login`).
- MinIO and `mc` come from Chainguard images pinned by digest (official `minio/minio` images are no longer published; the dev stack's `bitnamilegacy` images are for local dev only).
- Backups: `backup` container, 02:30 IST daily (`TZ=Asia/Kolkata`, supercronic): `pg_dump -Fc` + `mc mirror` into a dated folder → `rclone copy` + verify to `BACKUP_REMOTE` → prune remote copies older than 14 days → remove local copy. Fails loudly (non-zero exit, container logs).
- `.env.production.example` lists every variable; `TRUST_PROXY_HOPS=1`. There is no `SESSION_SECRET` (removed: nothing used it).

## How to work here

- **Verify, don't infer.** Read the code, run the tests, check the real config before claiming something.
- Build one phase at a time from a written plan in `docs/superpowers/plans/`, test-first, and review each change before merging. End each phase with a check on real accounts and update **Status** and **Pending** above.
- Secrets (Meta tokens, AI keys, `TOKEN_ENC_KEY`, SMTP password) only in environment variables — never in code, logs, commits or chat. `.env*` files other than the two `*.example` files are never committed.
- No `console.log` in committed code. Comment the *why*, matching the surrounding files.
- UI copy in plain English; one main button per screen.
- Don't commit or push unless the user asks. Push to `origin` on GitHub (above).
- Never run ad-hoc schema or data changes against production; ship changes through a migration.
- Out of scope for now: LinkedIn, non-English captions, paid ad boosting, WhatsApp Channels
  (unofficial tools break WhatsApp's terms), selling to other companies.
