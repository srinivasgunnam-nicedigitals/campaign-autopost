# People and Brand Access Implementation Plan

> **Implementer: Codex. Reviewer: Claude.** Follow the tasks in order and tick each step as you
> finish it. The reviewer does not write code; findings come back to you.

## How to work

- Read `CLAUDE.md` first (it applies to every agent), then the spec below. This plan changes the
  Roles, Invites and Last-admin rules written there, as the spec says.
- Create branch `people-access` from `main`. Do not commit, push or merge unless the user asks.
- Test first: write each task's failing tests, run them and see them fail, then implement.
- If the plan is wrong or unclear, stop and say so in your report. Do not quietly do something
  else, and do not weaken or delete a test to make it pass (the plan names the ones to remove).
- Never print or commit a secret from `.env`.
- Local setup: `pnpm docker:up`, then `pnpm db:migrate`. Another product on this machine
  (aivastra) sometimes holds ports 3000, 4000, 4100 and 4200: do not stop it or touch its files;
  use API 4300 and web 3100. `drizzle-kit`'s rename prompt needs a real terminal.
- After each task, report: files changed, the commands you ran with their pass/fail counts,
  anything skipped, and every place you departed from the plan. Then wait for review.

**Goal:** Only the Owner invites people and assigns brands and roles, from one People screen; one invite can cover several brands.

**Architecture:** A brand invite becomes an `invites` row of kind `brands` plus `invite_brands` rows. New Owner-only `/api/people` routes replace the per-brand invite and member routes. The web gets `/owner/people`; Settings → Team becomes read-only.

**Tech Stack:** unchanged (Fastify, Drizzle/Postgres, Next.js, Vitest, Playwright).

**Spec:** `docs/superpowers/specs/2026-12-03-people-access-design.md`

## Global Constraints

- Every `/api/people*` route is Owner only: signed in but not Owner → 403; signed out → 401.
- Roles are exactly `creator | approver | admin`. `team.manage` belongs to no role.
- A brand invite can never make anyone an Owner.
- Invites stay single-use, 7 days, token stored only as a hash, never logged.
- Every access change writes its audit row in the same transaction, one per brand affected.
- Archived brands are never offered, granted or removed.
- Migrations are append-only: add `0005`, touch no earlier one.
- Plain English on screen, one main button per screen, shadcn `Select` (never raw `<select>`), touch targets ≥ 44px, controls disabled until `useHydrated()`.
- No commits unless the user asks (`CLAUDE.md`).

## Review Focus

1. A brand invite accepted by anyone never sets `isOwner`, whatever its brand rows hold. (Task 2)
2. An email typed with different capitals for an existing account is that account, not a new invite. (Task 2)
3. Two simultaneous invites for one email leave exactly one live link; two simultaneous access saves leave one complete set, not a mix. (Task 2)
4. An invite accepted after one of its brands was archived grants the others without an error. (Task 2)
5. Access removed while the person has the app open: their next request for that brand is 404. (Task 2)

---

### Task 1: Roles, schema 0005, shared shapes

**Files:**
- Modify: `packages/shared/src/roles.ts`, `schemas/invites.ts`, `schemas/workspaces.ts` (drop `MemberRoleBody`), `index.ts`
- Create: `packages/shared/src/schemas/people.ts`
- Modify: `packages/db/src/schema/invites.ts`; create `packages/db/src/migrations/0005_*.sql` with its snapshot
- Test: `packages/shared/test/roles.test.ts`, `schemas.test.ts`

**Interfaces (produces):**
- `Email` (zod, trimmed, lower-cased) exported from `schemas/invites.ts`; `InviteBody` removed.
- `BrandAccess = { workspaceId: uuid, role: Role }`
- `InvitePersonBody = { email: Email, brands: BrandAccess[] }` (at least 1, no repeated brand)
- `AccessBody = { brands: BrandAccess[] }` (may be empty, no repeated brand)
- Types: `PersonBrand = BrandAccess & { name: string; slug: string }`; `Person = { userId; email; name: string|null; isOwner: boolean; brands: PersonBrand[] }`; `PendingInvite = { id; email; brands: PersonBrand[]; expiresAt: string }`; `PeopleList = { people: Person[]; invites: PendingInvite[]; brands: { workspaceId; name; slug }[] }`
- DB: `invites.kind text not null default 'brands'` (check `owner|brands`); table `invite_brands(invite_id → invites on delete cascade, workspace_id → workspaces, role text check creator|approver|admin, primary key (invite_id, workspace_id))`; unique index `invites_one_open_per_email_kind (email, kind)` where not accepted and not revoked, replacing `invites_one_open_per_email_workspace`. `invites.workspace_id` and `role` stay, unused.

- [ ] **Step 1: Failing tests.** In `roles.test.ts` the admin row is `['post.create','post.approve','post.schedule','brand.settings']`. In `schemas.test.ts`: `InvitePersonBody.safeParse({email:'A@x.com', brands:[]}).success === false`; a repeated `workspaceId` fails; `AccessBody.parse({brands:[]})` succeeds; the parsed email is `'a@x.com'`.
- [ ] **Step 2:** `pnpm test` → those fail.
- [ ] **Step 3:** Implement roles and schemas.
- [ ] **Step 4:** Edit the DB schema, `pnpm db:generate`. In the generated SQL add, before the new index is created: `update invites set kind = 'owner' where workspace_id is null;` and `update invites set revoked_at = now() where kind = 'brands' and accepted_at is null and revoked_at is null;`. Check the snapshot `prevId` chain.
- [ ] **Step 5:** `pnpm test` passes.

### Task 2: People API

**Files:**
- Create: `apps/api/src/people/routes.ts`, `service.ts`; test `apps/api/test/people.int.test.ts`
- Modify: `apps/api/src/invites/{service,routes}.ts`, `cli/create-owner.ts`, `workspaces/{routes,service,guard}.ts`, `meta/routes.ts` (use the shared `requireOwner`), `app.ts`
- Modify tests: `invites.int.test.ts`, `workspaces.int.test.ts`, `create-owner.int.test.ts`

**Interfaces:**
- Consumes: Task 1 shapes and tables.
- Produces:
  - `requireOwner` (preHandler) in `workspaces/guard.ts`.
  - `createInvite(db, audit, { actorId, kind: 'owner'|'brands', brands: BrandAccess[], email, now, auditExtra? }) → { id, token, expiresAt }`
  - `GET /api/invites/:token → { email, kind, brands: { name, role }[] }`
  - `GET /api/people → PeopleList`
  - `POST /api/people/invites` → `201 { result: 'invited', email, emailQueued }` or `200 { result: 'added', email }`; Owner's address → 409 `already_owner`
  - `PUT /api/people/:userId/access` → `200 { ok: true }`; unknown user → 404; Owner → 409 `already_owner`
  - `POST /api/people/invites/:id/resend` → `{ emailQueued }`; `DELETE /api/people/invites/:id` → `{ ok: true }`; not open → 404
- Removed: `POST /api/workspaces/:slug/invites`, `POST /api/invites/owner`, `PATCH|DELETE /api/workspaces/:slug/members/:userId`, `changeRole`, `removeMember`, `LastAdminError`. `GET …/members` stays.

Behaviour:
- Adding to an existing account sets the listed brands' roles and leaves their other brands alone; it also revokes that email's open brand invite.
- `PUT access` replaces the person's set among non-archived brands, with the user row locked first. Audit actions: `member.add`, `member.role_change`, `member.remove`.
- Unknown or archived `workspaceId` in a body → 404, nothing changes.
- Accepting a `brands` invite adds every non-archived brand on it; one already held keeps its current role.
- The invite email passes the brand names joined with ", " as `workspaceName`.
- `owner:create` calls `createInvite` with `kind: 'owner'`, `brands: []`.

- [ ] **Step 1: Failing tests** in `people.int.test.ts` (same app and session helpers as `invites.int.test.ts`):
  - `only the Owner may use People`: admin, approver, creator get 403 on all five routes; anonymous gets 401.
  - `one invite grants exactly the ticked brands`: alpha=creator, beta=approver → accept → two memberships with those roles, `isOwner === false`, second accept 410.
  - `an existing account gets brands at once`: address in capitals → `result: 'added'`, no email job, no open invite, other brands unchanged.
  - `saving access replaces the set and takes effect at once`: after removing alpha, that person's `GET /api/workspaces/alpha` is 404; `{brands:[]}` is accepted; audit rows match.
  - `an Owner cannot be invited or edited` → 409 `already_owner`.
  - `concurrent invites leave one live link`; `concurrent access saves leave one complete set`.
  - `an archived brand on an invite is skipped`; an archived brand in a request body → 404.
  - `resend replaces the link` (old 410, new 200); `cancel` → 410.
  - In `workspaces.int.test.ts`: the removed member routes return 404; delete the last-admin tests.
- [ ] **Step 2:** `pnpm test:integration` → the new tests fail.
- [ ] **Step 3:** Implement, and move the surviving invite tests (expiry, concurrency, login_required, password rules, rate limit, log redaction) onto the new create route.
- [ ] **Step 4:** `pnpm test:integration` and `pnpm typecheck` pass for API and packages.

### Task 3: Screens

**Files:**
- Create: `apps/web/src/app/(app)/owner/people/page.tsx`, `PeopleList.tsx`, `AccessDialog.tsx`
- Modify: `components/Sidebar.tsx`, `lib/nav.ts`, `lib/settings.ts`, `components/auth/InviteForm.tsx`, `w/[slug]/settings/{page,TeamSection}.tsx`, `(app)/owner/page.tsx`
- Delete: `(app)/owner/InviteOwner.tsx`
- Test: `apps/web/test/nav.test.ts`, `settings.test.ts`

**Interfaces:** consumes the Task 2 routes. Produces `PEOPLE_PATH = '/owner/people'`.

Behaviour:
- `/owner/people`: non-Owner gets `notFound()`. Rows show name, email, "Brand: Role" per brand, "No brands", or "Owner, all brands" with no button. Open invites show "Invited: Brand (Role)" with Send again and Cancel (confirm first). Main button: "Invite person".
- `AccessDialog` (used for invite and edit): email field when inviting; one row per brand with a checkbox and a role `Select` (default Creator, disabled until ticked); Save is refused with a plain message when inviting with nothing ticked. After an existing account is added: "{email} already has an account. They have the brands now."
- Sidebar for the Owner: "People" and "Owner tools"; only one of them is marked current on its page.
- Invite page: title "You're invited to Bakery and Gym"; description lists "Bakery as Creator, Gym as Approver".
- Settings → Team: names and roles as text; for the Owner, a "Manage in People" link and the self-approval switch. Read-only note reads "Only admins can change brand settings."

- [ ] **Step 1: Failing tests:** `nav.test.ts`: the Owner tools link is not current on `/owner/people`; `settings.test.ts`: an admin has `manageTeam === false` and `readOnly === false`.
- [ ] **Step 2:** `pnpm test` → fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm --filter @cap/web build` pass.

### Task 4: Browser tests and docs

**Files:** create `apps/web/e2e/people.spec.ts`; modify `settings.spec.ts`, `shell.spec.ts`, `CLAUDE.md`, `docs/deploy.md`, the spec's status line.

- [ ] **Step 1:** `people.spec.ts`: the Owner gives an existing user a second brand → that user sees both in the switcher and no People link, and `/owner/people` is 404; the Owner removes one → it leaves the switcher and its URL is 404; at 390px wide People has no sideways scroll.
- [ ] **Step 2:** Update `settings.spec.ts` (admin has no invite or role controls; no "Invite another Owner") and the read-only wording in both specs.
- [ ] **Step 3:** Run e2e with `E2E_API_PORT=4300`, `E2E_BASE_URL` and `APP_URL=http://localhost:3100`, web on 3100 (or the default ports if free) → all pass.
- [ ] **Step 4:** `CLAUDE.md`: Roles and Approval rows, Screens (People), Invites invariant, remove the Last-admin invariant, migrations `0000–0005`. `docs/deploy.md`: gate step 1 invites from People; remove the claim that password resets are emailed.
- [ ] **Step 5:** `pnpm db:migrate` on the dev database, then `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration` all pass.

---

## Review (done by Claude after each task)

1. Read the whole diff against this task and the spec; report anything missing or extra.
2. Run the task's checks myself rather than trusting the report.
3. Work through the Review Focus lines the task owns, trying to break each one.
4. Check the Global Constraints: Owner-only routes, audit rows in the same transaction, no token
   or secret in logs, migration 0000–0004 untouched.
5. Verdict: **approved**, or findings ranked by severity with `file:line` and a failing example.

