# Phase 1 – Foundations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A running, deployable skeleton of the platform: people log in, belong to brand workspaces with roles, the Owner connects Meta accounts to each brand, and a "check this brand" button proves we can post to its Facebook Page, Instagram account and WhatsApp number — without publishing anything.

**Architecture:** pnpm monorepo. `apps/web` (Next.js) talks only to `apps/api` (Fastify) through same-origin `/api/*`; `apps/worker` (BullMQ) does background jobs (Phase 1: invite emails). Postgres via Drizzle in `packages/db`; roles, permissions and request/response shapes in `packages/shared`. Every workspace-scoped route resolves the caller's membership first and answers 404 for anything outside it.

**Tech Stack:** Node 22 LTS, TypeScript 5 (strict, ESM), pnpm workspaces, Next.js 15 (App Router) + shadcn/ui + Tailwind, Fastify 5 + `fastify-type-provider-zod`, Drizzle ORM + drizzle-kit, Postgres 16, Redis 7 + BullMQ, MinIO (`@aws-sdk/client-s3` + presigner), `@node-rs/argon2`, nodemailer, pino, Vitest, Biome, Docker Compose, Caddy.

**Spec:** `CLAUDE.md` (decisions) and the approved brief https://claude.ai/artifact/C3v1Df5APmJn9nHQgKLaPN. Screens: `docs/mockups/*.dc.html` (agreed 2026-12-01).

## Global Constraints

- Standalone product: no code, data, accounts or infrastructure shared with aivastra.
- Node ≥ 22, ESM only (`"type": "module"` everywhere), TypeScript `strict: true`. pnpm only; never commit npm/yarn lockfiles.
- Postgres, Redis, MinIO and Mailpit bind to `127.0.0.1` only, in every compose file.
- Secrets (Meta tokens, AI keys, `TOKEN_ENC_KEY`, `SESSION_SECRET`, SMTP password) only in env; the pino logger redacts `password`, `token`, `accessToken`, `authorization`, `cookie`, `*.secret`.
- Meta tokens are stored only encrypted (AES-256-GCM, `iv:tag:ciphertext` base64, key = `TOKEN_ENC_KEY`, 32 bytes base64) and never returned by any API response.
- Roles: per workspace `creator | approver | admin`; above all workspaces `users.isOwner`. Owner can do everything in every workspace.
- Every workspace-scoped query filters by `workspaceId`; a resource in another workspace is a 404, never a 403 (don't confirm it exists).
- Admin/Owner mutations write `audit_log` inside the same transaction (`recordAudit(tx, …)`); if the audit insert fails, the mutation rolls back.
- UI copy in plain English ("Post time", not "cron"); one main button per screen; touch targets ≥ 44px; colours from the mockups: accent `#2563EB`, ink `#18181B`, muted `#52525B`, border `#E4E4E7`, page `#F7F7F5`; font Inter.
- Nothing in Phase 1 publishes publicly: the Facebook check post is created `published=false` and deleted; the Instagram check creates a media container and never publishes it.
- Meta Graph API version comes from `META_GRAPH_VERSION` (set it to the current version on developers.facebook.com when implementing; no hard-coded version string elsewhere).

## Review Focus

1. **Email case:** `Asha@Brand.com` invited, logs in as `asha@brand.com` → works; emails are stored lower-cased and unique case-insensitively. (Task 5)
2. **Invite reuse or expiry:** accepting an invite twice, or after 7 days, says "This invite link has expired or was already used" — never creates a second user or a 500. (Task 7)
3. **Last admin:** removing or demoting the last `admin` of a workspace is refused with "A brand needs at least one admin"; Owners can't remove their own Owner flag. (Task 6)
4. **Dead Meta token:** an expired or revoked token makes the check return per-platform plain sentences ("Meta no longer accepts our access key for this brand. Ask the Owner to reconnect.") with HTTP 200, not a 500. (Task 10)
5. **Stale session after removal:** a member removed from a workspace gets 404 on that workspace's routes on their very next request, with no cached membership. (Task 6)

---

### Task 0: Meta access check on one real brand (manual, no code)

The brief's first Phase 1 task. It decides whether Standard Access is enough before anything depends on it.

- [ ] **Step 1:** In business.facebook.com, confirm (or create) our Business portfolio; note `META_BUSINESS_ID`.
- [ ] **Step 2:** Create a Meta developer app owned by that portfolio (type Business). Add products: Facebook Login for Business, Instagram Graph API, WhatsApp. Add the privacy-policy URL.
- [ ] **Step 3:** Create a system user (Admin), assign it the app and one launch brand's Page, Instagram account and WhatsApp Business account with full control. Generate a never-expiring token with `pages_show_list, pages_manage_posts, pages_read_engagement, instagram_basic, instagram_content_publish, instagram_manage_insights, whatsapp_business_management, whatsapp_business_messaging, business_management`.
- [ ] **Step 4:** In Graph API Explorer with that token run `GET /me/accounts?fields=id,name,instagram_business_account{id,username}` and `GET /{META_BUSINESS_ID}/client_whatsapp_business_accounts` (and `owned_whatsapp_business_accounts`).
  Expected: the brand's Page, its Instagram account and its WhatsApp account all appear.
- [ ] **Step 5:** Record the result in `docs/progress.md` (create it: dated log, newest first). If an asset is missing or a call says Advanced Access is required, record which, and agree with the brand to move that asset into our portfolio before Task 10's check is run against it.

---

### Task 1: Monorepo scaffold and local infrastructure

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `biome.json`, `vitest.workspace.ts`, `.gitignore`, `.env.example`, `.nvmrc` (`22`)
- Create: `infra/docker-compose.dev.yml` (postgres:16, redis:7, minio, mailpit; all ports `127.0.0.1:`; MinIO bucket `media` created by an `mc` init container)
- Create: `packages/shared/package.json`, `packages/shared/src/index.ts`, `packages/shared/test/smoke.test.ts`

**Interfaces:**
- Produces: root scripts `dev`, `build`, `typecheck`, `lint`, `test`, `test:integration`, `docker:up`, `docker:down`, `db:generate`, `db:migrate`; workspace globs `apps/*`, `packages/*`.

- [ ] **Step 1:** Write `packages/shared/test/smoke.test.ts` asserting `VERSION === '0.1.0'` imported from `../src/index.js`.
- [ ] **Step 2:** Run `pnpm test` → FAIL (module missing).
- [ ] **Step 3:** Create the scaffold files above; export `VERSION = '0.1.0'` from `packages/shared/src/index.ts`. `.env.example` lists every env var used in this plan with a comment each and empty secret values.
- [ ] **Step 4:** Run `pnpm install && pnpm test && pnpm lint && pnpm typecheck` → all pass. Run `pnpm docker:up` then `docker compose -f infra/docker-compose.dev.yml ps` → 4 services healthy; `docker compose -f infra/docker-compose.dev.yml config | grep -E '^\s+- (127\.0\.0\.1|0\.0\.0\.0)'` shows only `127.0.0.1`.
- [ ] **Step 5:** Commit `chore: monorepo scaffold and local infrastructure`.

---

### Task 2: Database schema, migrations and test harness

**Files:**
- Create: `packages/db/src/schema/{users,sessions,workspaces,members,invites,audit,meta}.ts`, `packages/db/src/schema/index.ts`, `packages/db/src/index.ts`, `packages/db/drizzle.config.ts`, `packages/db/src/migrations/*` (generated)
- Create: `packages/db/test/helpers/testdb.ts`, `packages/db/test/schema.int.test.ts`

**Interfaces:**
- Produces: `createDb(url: string): Db`; `* as schema`; re-exported drizzle operators (`eq`, `and`, `inArray`, `sql`).
- Produces: `withTestDb(): { db: Db; url: string; teardown(): Promise<void> }` — creates a random-named database on the dev Postgres, runs migrations, drops it in teardown.
- Tables (uuid PKs `id` default random, `createdAt timestamptz default now()`):
  - `users(email text not null, unique on lower(email); name text; passwordHash text null; isOwner bool default false; disabledAt timestamptz null)`
  - `sessions(userId → users cascade; tokenHash text unique; expiresAt timestamptz; lastSeenAt timestamptz)`
  - `workspaces(name text; slug text unique; allowSelfApproval bool default false; archivedAt timestamptz null)`
  - `workspace_members(workspaceId → workspaces; userId → users; role text check in ('creator','approver','admin'); unique(workspaceId,userId))`
  - `invites(email text; workspaceId → workspaces null (null = Owner invite); role text null; tokenHash text unique; invitedBy → users; expiresAt; acceptedAt null)`
  - `audit_log(actorId → users null; workspaceId null; action text; targetType text; targetId text; detail jsonb)` + trigger `audit_log_no_mutation` raising on UPDATE/DELETE
  - `meta_connections(businessId text; tokenEnc text; label text; lastCheckedAt null; lastCheckOk bool null)` (one row in practice; Owner-only)
  - `workspace_accounts(workspaceId → workspaces; platform text check in ('facebook','instagram','whatsapp'); externalId text; displayName text; pageTokenEnc text null; connectionId → meta_connections; unique(platform, externalId))`

- [ ] **Step 1:** Write `schema.int.test.ts`: (a) inserting two users `A@x.com` and `a@x.com` fails on the second; (b) `UPDATE audit_log` throws; (c) the same `(platform, externalId)` cannot be assigned to two workspaces.
- [ ] **Step 2:** Run `pnpm --filter @cap/db test:integration` → FAIL.
- [ ] **Step 3:** Write the schema files, `createDb`, `withTestDb`; run `pnpm db:generate`; hand-add the audit trigger and the `lower(email)` unique index to the generated SQL migration.
- [ ] **Step 4:** Run the integration tests → PASS. Run `pnpm db:migrate` against the dev database → applies cleanly.
- [ ] **Step 5:** Commit `feat(db): schema for users, workspaces, roles, invites, audit and Meta accounts`.

---

### Task 3: Roles and permissions in `packages/shared`

**Files:**
- Create: `packages/shared/src/roles.ts`, `packages/shared/src/schemas/{auth,workspaces,invites,accounts}.ts`
- Test: `packages/shared/test/roles.test.ts`

**Interfaces:**
- Produces: `type Role = 'creator' | 'approver' | 'admin'`; `type Action = 'post.create' | 'post.approve' | 'post.schedule' | 'brand.settings' | 'team.manage' | 'accounts.connect' | 'workspace.create' | 'workspace.selfApproval'`.
- Produces: `can(actor: { isOwner: boolean; role: Role | null }, action: Action): boolean`.
- Produces: zod schemas `LoginBody`, `Me`, `WorkspaceSummary`, `CreateWorkspaceBody`, `InviteBody`, `AcceptInviteBody`, `MemberRoleBody`, `AccountCheckResult` (`{ platform; ok: boolean; message: string }[]`).

- [ ] **Step 1:** Write `roles.test.ts` as a table test: creator → `post.create` only; approver → `post.create, post.approve, post.schedule`; admin → approver's plus `brand.settings, team.manage`; `accounts.connect, workspace.create, workspace.selfApproval` → Owner only; Owner with `role: null` → every action; non-owner with `role: null` → none.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement `can` as a lookup table. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(shared): role permissions and API schemas`.

---

### Task 4: API skeleton

**Files:**
- Create: `apps/api/src/env.ts`, `apps/api/src/app.ts`, `apps/api/src/main.ts`, `apps/api/src/plugins/{errors,db}.ts`, `apps/api/src/routes/health.ts`
- Test: `apps/api/test/health.test.ts`, `apps/api/test/helpers/app.ts`

**Interfaces:**
- Produces: `loadEnv(src = process.env): Env` (zod; fails fast listing missing vars). Env keys: `DATABASE_URL, REDIS_URL, SESSION_SECRET, TOKEN_ENC_KEY, APP_URL, S3_ENDPOINT, S3_PUBLIC_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY, S3_BUCKET, SMTP_URL, MAIL_FROM, META_GRAPH_VERSION, META_GRAPH_BASE_URL` (default `https://graph.facebook.com`; tests point it at a stub), `META_BUSINESS_ID`.
- Produces: `buildApp(deps: { env: Env; db: Db; queue: EmailQueue; graph: GraphClient; storage: Storage; now?: () => Date }): Promise<FastifyInstance>` — all routes under `/api`.
- Produces: `buildTestApp(overrides?)` helper using `withTestDb()` and fakes for queue/graph/storage.
- Error shape for every 4xx/5xx: `{ error: { code: string; message: string } }`, message in plain English; 5xx never leaks internals.

- [ ] **Step 1:** Test `GET /api/health` → 200 `{ ok: true }`; test an unknown route → 404 with the error shape; test `loadEnv({})` throws naming `DATABASE_URL`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(api): app factory, env, error shape, health`.

---

### Task 5: Login, logout and sessions

**Files:**
- Create: `apps/api/src/auth/{password,sessions,routes,guard}.ts`
- Test: `apps/api/test/auth.int.test.ts`

**Interfaces:**
- Produces: `hashPassword(pw: string): Promise<string>`, `verifyPassword(hash: string, pw: string): Promise<boolean>` (argon2id).
- Produces: `createSession(db, userId): Promise<{ token: string; expiresAt: Date }>` (32 random bytes base64url; only `sha256(token)` stored; 30-day expiry, sliding: `lastSeenAt` and `expiresAt` refreshed at most once per hour).
- Produces: Fastify decorator `requireUser` → `req.user: { id; email; name; isOwner }`.
- Routes: `POST /api/auth/login {email,password}` → 200 `Me` + cookie `sid` (httpOnly, Secure in prod, SameSite=Lax, Path=/); wrong email or password → 401 "Email or password is wrong" (same message for both); `POST /api/auth/logout` → deletes the session, clears cookie; `GET /api/me` → `Me` (user + `workspaces: WorkspaceSummary[]` with role). Login rate limit: 10 per 15 min per IP + email.

- [ ] **Step 1:** Tests: login success sets `sid` and `/api/me` returns the user; **login with differently-cased email works** (Review Focus 1); wrong password → 401 with the shared message; disabled user → 401; logout then `/api/me` → 401; expired session → 401; 11th failed attempt → 429.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(api): email and password login with server-side sessions`.

---

### Task 6: Workspaces, membership and the workspace guard

**Files:**
- Create: `apps/api/src/workspaces/{routes,guard,service}.ts`, `apps/api/src/audit.ts`
- Test: `apps/api/test/workspaces.int.test.ts`

**Interfaces:**
- Consumes: `can()` (Task 3), `requireUser` (Task 5).
- Produces: `recordAudit(tx, { actorId, workspaceId, action, targetType, targetId, detail })`.
- Produces: `requireWorkspace(action: Action)` preHandler for routes with `:slug` — loads membership fresh from the DB on every request (no cache), 404 if the user isn't a member (Owner always passes), 403 "You don't have permission to do that" if member but `can()` is false; sets `req.workspace` and `req.role`.
- Routes: `POST /api/workspaces` (Owner) `{name}` → slug from name, unique with `-2`, `-3`…; `GET /api/workspaces/:slug`; `PATCH /api/workspaces/:slug {name?, allowSelfApproval?}` (`allowSelfApproval` Owner only); `GET /api/workspaces/:slug/members`; `PATCH /api/workspaces/:slug/members/:userId {role}` and `DELETE …/members/:userId` (`team.manage`). Each mutation calls `recordAudit` in its transaction.

- [ ] **Step 1:** Tests: Owner creates "Brand A" → slug `brand-a`, second "Brand A" → `brand-a-2`; a member of `brand-a` requesting `brand-b` → 404; creator calling member PATCH → 403; admin sets `allowSelfApproval` → 403, Owner → 200; **demoting or removing the last admin → 409 "A brand needs at least one admin"** (Review Focus 3); **removed member's next request → 404** (Review Focus 5); each mutation leaves one `audit_log` row; a forced audit failure (stub `recordAudit` to throw) leaves the role unchanged.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(api): workspaces, roles and per-request workspace guard`.

---

### Task 7: Email invites and the worker

**Files:**
- Create: `apps/api/src/invites/{routes,service}.ts`, `apps/api/src/queue.ts`
- Create: `apps/worker/src/{main,email,mailer}.ts`, `apps/worker/src/templates/invite.ts`
- Test: `apps/api/test/invites.int.test.ts`, `apps/worker/test/email.test.ts`

**Interfaces:**
- Produces: `EmailQueue = { enqueue(job: { kind: 'invite'; to: string; inviterName: string; workspaceName: string | null; link: string }): Promise<void> }` (BullMQ queue `email`, 5 attempts, exponential backoff 30 s).
- Produces: worker `handleEmailJob(job, mailer: { send(msg: { to; subject; text; html }): Promise<void> })`.
- Routes: `POST /api/workspaces/:slug/invites {email, role}` (`team.manage`; admins may invite only `creator|approver|admin` into their own workspace); `POST /api/invites/owner {email}` (Owner; invite with `workspaceId: null`, makes the new user an Owner); `GET /api/invites/:token` → `{ email, workspaceName, role }` or 410; `POST /api/invites/:token/accept {name, password}` → creates the user if new (or adds membership if the email already exists and is logged in as that user), marks `acceptedAt`, logs them in. Link = `${APP_URL}/invite/${token}`; 7-day expiry; only `sha256(token)` stored. Password: at least 10 characters.
- Subject: "You're invited to {workspaceName} on Campaign Posting" (Owner invite: "…to Campaign Posting as an Owner").

- [ ] **Step 1:** API tests: invite enqueues one job with the right link; **accepting twice → second 410 "This invite link has expired or was already used"; accepting after 7 days (inject `now`) → 410; two concurrent accepts → exactly one user created** (Review Focus 2); invite to an email that is already a member → 409 "Already on this brand's team"; 9-character password → 400. Worker test: `handleEmailJob` calls `mailer.send` once with the subject above and the link in both text and html.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (accept runs in one transaction with `UPDATE invites SET acceptedAt=now() WHERE tokenHash=$1 AND acceptedAt IS NULL AND expiresAt > now() RETURNING *`). **Step 4:** Run → PASS. Then manually: `pnpm dev`, send an invite, open Mailpit at `http://127.0.0.1:8025` → the email is there with a working link.
- [ ] **Step 5:** Commit `feat: email invites with worker delivery`.

---

### Task 8: Owner bootstrap command

**Files:**
- Create: `apps/api/src/cli/create-owner.ts`; root script `owner:create`
- Test: `apps/api/test/create-owner.int.test.ts`

**Interfaces:**
- Produces: `createOwnerInvite(db, email: string, appUrl: string): Promise<string>` → the invite link; CLI `pnpm owner:create --email you@company.com` prints it (no email sent: the first Owner may not have working SMTP yet).

- [ ] **Step 1:** Test: returns a link whose token accepts into a user with `isOwner = true`; running twice for the same email returns a new link and invalidates the old one.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(api): owner bootstrap command`.

---

### Task 9: Token encryption, storage and the Meta Graph client

**Files:**
- Create: `apps/api/src/crypto/tokens.ts`, `apps/api/src/storage.ts`, `apps/api/src/meta/graph.ts`
- Test: `apps/api/test/tokens.test.ts`, `apps/api/test/graph.test.ts`

**Interfaces:**
- Produces: `encryptToken(plain: string, keyB64: string): string`, `decryptToken(enc: string, keyB64: string): string` (AES-256-GCM, random 12-byte iv, output `iv:tag:ct` base64; wrong key throws `TokenKeyError`).
- Produces: `Storage = { putObject(key, body, contentType): Promise<void>; presignGet(key, ttlSeconds): Promise<string> }` — presigned URLs use `S3_PUBLIC_ENDPOINT` so Meta can fetch them.
- Produces: `GraphClient = { get<T>(path, token, query?): Promise<T>; post<T>(path, token, body): Promise<T>; del(path, token): Promise<void> }` built by `createGraphClient({ baseUrl, version, fetchImpl = fetch })`; Meta errors become `GraphError { status; code; subcode; message; kind: 'auth' | 'permission' | 'rate_limit' | 'other' }` (code 190 → `auth`; 10, 200–299 → `permission`; 4, 17, 32, 613 → `rate_limit`). Never logs the token or the request URL's `access_token`.

- [ ] **Step 1:** Tests: round-trip encrypt/decrypt; tampered ciphertext throws; wrong key throws `TokenKeyError`; two encryptions of the same token differ. Graph tests with a fake `fetch`: success JSON returned; `{error:{code:190}}` → `GraphError` kind `auth`; code 200 → `permission`; the token travels in the `Authorization: Bearer` header, not the URL.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(api): token encryption, media storage and Meta Graph client`.

---

### Task 10: Connect Meta accounts and the brand check

**Files:**
- Create: `apps/api/src/meta/{connection,discover,check,routes}.ts`, `apps/api/assets/check-image.jpg` (1080×1080 plain image, ours)
- Test: `apps/api/test/meta.int.test.ts`

**Interfaces:**
- Consumes: `GraphClient`, `Storage`, `encryptToken/decryptToken`, `requireWorkspace`.
- Produces: `discoverAssets(graph, token, businessId): Promise<Asset[]>` where `Asset = { platform; externalId; displayName; pageToken?: string }` — Pages from `GET /me/accounts?fields=id,name,access_token,instagram_business_account{id,username}`; WhatsApp numbers from `GET /{businessId}/owned_whatsapp_business_accounts` and `/client_whatsapp_business_accounts`, then `GET /{wabaId}/phone_numbers?fields=id,display_phone_number,verified_name`.
- Produces: `checkWorkspace(deps, workspaceId): Promise<AccountCheckResult>` — per connected account: Facebook `POST /{pageId}/feed {message:'Connection check', published:false}` with the page token, then `DELETE /{postId}`; Instagram upload `check-image.jpg` to `checks/{uuid}.jpg`, presign 10 min, `POST /{igId}/media {image_url, caption:'Connection check'}` and stop (never `media_publish`); WhatsApp `GET /{phoneId}?fields=display_phone_number,verified_name,quality_rating,name_status`. Updates `meta_connections.lastCheckedAt/lastCheckOk`.
- Plain messages: ok → "Ready to post"; `auth` → "Meta no longer accepts our access key for this brand. Ask the Owner to reconnect."; `permission` → "Meta hasn't given us permission to post here yet. The Owner needs to add this account to our Business portfolio."; `rate_limit` → "Meta is limiting requests right now. Try again in an hour."; WhatsApp `name_status` not approved → "Connected, but Meta hasn't approved the display name yet."
- Routes (Owner): `PUT /api/meta/connection {token, label}` (verifies with `GET /me` first; stores encrypted); `GET /api/meta/assets` → discovered assets with which workspace each is assigned to; `PUT /api/workspaces/:slug/accounts {externalIds: string[]}` (assign; page tokens stored encrypted). Routes (`brand.settings` or Owner): `GET /api/workspaces/:slug/accounts` (no tokens in the response); `POST /api/workspaces/:slug/accounts/check` → `AccountCheckResult`.

- [ ] **Step 1:** Tests with a fake Graph and fake Storage: connection with a token `GET /me` rejects → 400 "That access key didn't work"; discovery maps a Page with an Instagram account into two assets; assigning an asset already in another workspace → 409; check with all ok → three "Ready to post"; **check when Graph returns code 190 → 200 with the `auth` message for every platform** (Review Focus 4); the Facebook check always issues the DELETE even if a later platform fails; Instagram check never calls `media_publish`; no response body or log line contains the raw token (assert on captured pino output).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Manual check against the Task 0 brand: `pnpm dev`, connect the real system-user token, assign the brand's three assets, press check → three "Ready to post", nothing visible on the Page or Instagram feed. Record in `docs/progress.md`.
- [ ] **Step 6:** Commit `feat: connect Meta accounts per brand and check posting access`.

---

### Task 11: Web app, login and invite acceptance

**Files:**
- Create: `apps/web` (Next.js 15, Tailwind, shadcn/ui init with tokens from Global Constraints), `apps/web/next.config.ts` (rewrite `/api/:path*` → `API_INTERNAL_URL`), `apps/web/src/lib/api.ts`, `apps/web/src/middleware.ts`, `apps/web/src/app/(auth)/login/page.tsx`, `apps/web/src/app/(auth)/invite/[token]/page.tsx`
- Test: `apps/web/test/api.test.ts`, `apps/web/e2e/login.spec.ts` (Playwright)

**Interfaces:**
- Produces: `api<T>(path: string, init?: RequestInit): Promise<T>` (same-origin, `credentials: 'include'`; throws `ApiError { status; code; message }` from the error shape).
- Middleware: no `sid` cookie → redirect to `/login?next=…` for everything except `/login`, `/invite/*`, `/_next/*`.

- [ ] **Step 1:** Unit test `api()` turns `{error:{code,message}}` into `ApiError`. E2E (dev stack running, Playwright with `waitUntil: 'domcontentloaded'`): owner invite link → set name + password → lands on `/`; log out; log in → lands on `/`; wrong password shows "Email or password is wrong".
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(web): login and invite acceptance`.

---

### Task 12: Dashboard shell and brand switcher

**Files:**
- Create: `apps/web/src/app/(app)/layout.tsx`, `apps/web/src/components/{Sidebar,BrandSwitcher,PageHeader,ComingSoon}.tsx`, `apps/web/src/app/(app)/page.tsx` (redirects to the first workspace, or an empty state "You haven't been added to a brand yet" / Owner: "Create your first brand"), `apps/web/src/app/(app)/w/[slug]/{home,new,review,calendar,inbox,settings}/page.tsx`
- Test: `apps/web/e2e/shell.spec.ts`

**Interfaces:**
- Consumes: `GET /api/me`.
- Layout and copy follow `docs/mockups/Main.dc.html` (sidebar 220–260px, brand switcher at top, active item `#EFF6FF`/`#1D4ED8`, stacks above content below 820px). The brand switcher lists `me.workspaces`; picking one navigates to the same page under the new slug. Home, New post, Review, Calendar and Inbox render `ComingSoon` ("This screen arrives in Phase {n}" with n = 3, 2, 2, 3, 5) inside the real shell.

- [ ] **Step 1:** E2E: a user in two brands switches from `brand-a/home` to `brand-b/home` via the switcher; visiting a slug they don't belong to shows the 404 page; at 390px width the menu sits above the content and every menu link is at least 44px tall.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(web): dashboard shell with brand switcher`.

---

### Task 13: Settings – team, accounts and brands

**Files:**
- Create: `apps/web/src/app/(app)/w/[slug]/settings/{page,TeamSection,AccountsSection,BrandSection}.tsx`, `apps/web/src/app/(app)/owner/{page,ConnectMeta,AssignAccounts,NewBrand}.tsx`
- Test: `apps/web/e2e/settings.spec.ts`

**Interfaces:**
- Consumes: Task 6, 7 and 10 routes.
- Settings (per brand, follows `docs/mockups/Settings.dc.html`): Team list with role picker (shadcn `Select`, not a raw `<select>`) and "Invite by email"; Connected accounts list with a "Check connection" button showing each `AccountCheckResult` message; "Let creators approve their own posts" switch shown only to the Owner. Brand voice, templates and contacts sections are Phase 2/4 and are not built now.
- Owner page `/owner` (sidebar link visible only to Owners): create brand, connect Meta (token field, never shown again after saving: "Connected on {date}"), assign discovered accounts to brands, invite another Owner.

- [ ] **Step 1:** E2E with the API's Graph client pointed at a stub server (env `META_GRAPH_BASE_URL` for tests): Owner creates "Brand B", assigns its stubbed Page, presses Check connection → "Ready to post"; an admin of Brand B sees Team and Check but not the self-approval switch or `/owner`; a creator sees Settings read-only with no invite button.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(web): settings for team, connected accounts and owner tools`.

---

### Task 14: Production deployment

**Files:**
- Create: `apps/{api,web,worker}/Dockerfile` (multi-stage, non-root user), `infra/docker-compose.prod.yml`, `infra/Caddyfile`, `infra/backup.sh`, `infra/backup.cron`, `docs/deploy.md`, `.env.production.example`

**Interfaces:**
- Caddy serves `{$APP_DOMAIN}`: `/api/*` → `api:4000`, everything else → `web:3000`, `/media/*` → `minio:9000` (path-style, so presigned Instagram links work on the public domain; `S3_PUBLIC_ENDPOINT=https://{APP_DOMAIN}/media`). Only Caddy publishes ports (80, 443); everything else is internal.
- `backup.sh` nightly 02:30 IST: `pg_dump -Fc` and `mc mirror` of the bucket into a dated folder, then `rclone copy` to `BACKUP_REMOTE` (an off-VPS target chosen at deploy time), keeping 14 days remote. Exits non-zero and writes to the container log on any failure.
- `docs/deploy.md`: VPS prerequisites, DNS for the subdomain, first deploy, `pnpm db:migrate` via a one-shot container, `owner:create`, restoring a backup.

- [ ] **Step 1:** Run `docker compose -f infra/docker-compose.prod.yml --env-file .env.production.example config` → valid; grep its `ports:` → only Caddy's `80` and `443`.
- [ ] **Step 2:** Build and start the prod stack locally with `APP_DOMAIN=localhost`; `curl -k https://localhost/api/health` → `{"ok":true}`; the login page loads; a presigned check-image URL opens through `/media/`.
- [ ] **Step 3:** Run `infra/backup.sh` with `BACKUP_REMOTE` set to a local folder → a `.dump` and the bucket copy appear; restore the dump into a scratch database following `docs/deploy.md` → succeeds.
- [ ] **Step 4:** Commit `chore: production compose, Caddy, backups and deploy guide`.

---

## Phase 1 gate

Phase 1 is done when, on the deployed VPS: the Owner and one invited Admin can log in; the launch brand's workspace exists with its three Meta accounts assigned; **Check connection shows "Ready to post" for Facebook, Instagram and WhatsApp** (the roadmap's "Test post works" gate), with nothing published; and a nightly backup has landed off the VPS once. Record the result in `docs/progress.md`.
