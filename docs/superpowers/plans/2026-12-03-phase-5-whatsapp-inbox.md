# Phase 5: WhatsApp Inbox

> **On hold (decided 2026-12-03).** For now only Instagram and Facebook posting is built. Do not
> implement this plan until the user says so; when they do, check it against `main` first, since
> the code may have moved on.

> **Implementer: Codex. Reviewer: Claude.** Follow the tasks in order and tick each step as you
> finish it. The reviewer does not write code; findings come back to you.

## How to work

- Read `CLAUDE.md` first (it applies to every agent), then the spec below.
- **Phase 4 must be merged first.** This plan builds on its contacts, templates, `whatsapp_sends`,
  webhook (`apps/api/src/webhooks/meta.ts`) and STOP handling. If any Phase 4 name below differs
  from what was merged, stop and report it.
- Create branch `phase-5-inbox` from `main`. Do not commit, push or merge unless the user asks.
- Test first: write each task's failing tests, run them and see them fail, then implement.
- If the plan is wrong or unclear, stop and say so in your report. Do not quietly do something
  else, and do not weaken or delete a test to make it pass.
- Never print or commit a secret from `.env`. Never message a real phone number: every test uses
  the Graph stub.
- Local setup and e2e ports as in the Phase 4 plan (API 4300, web 3100, `NEXT_DIST_DIR=.next-e2e`;
  leave the user's `pnpm dev` on 3000/4000 alone).
- After each task, report: files changed, the commands you ran with their pass/fail counts,
  anything skipped, and every place you departed from the plan. Then wait for review.

**Goal:** Customers' WhatsApp replies arrive in a per-brand Inbox as threads that the team can read, answer (in their own words inside the 24-hour window, with an approved template after it), assign and mark done, with an unread count on Home and in the menu.

**Architecture:** The Phase 4 webhook also stores incoming messages: one `inbox_threads` row per (brand, phone) and one `inbox_messages` row per message, in and out. Replies are sent by the API at once (they are answers, not campaign posts, so they skip the post approval flow) and their receipts update through the same webhook. The web polls for new messages every 15 seconds while the Inbox is open; no websockets.

**Tech Stack:** unchanged from Phase 4.

**Spec:** the project brief (Requirement 9 "WhatsApp inbox per brand", screen table → Inbox, Roadmap: the gate is "a real customer reply being answered from the tool") and `CLAUDE.md` (Decisions → Inbox); screens `docs/mockups/Inbox.dc.html` (tabs Open / Assigned to me / Done; thread rows with "Assigned to you", "Not assigned", "Free reply window closed", "Unsubscribed automatically"; thread header "+91 ••••• ••[last 3] · replied to [Campaign name]", Assign, Mark done; window note "You can reply in your own words for 21 more hours. After that, only an approved template can be sent."; "Your reply", Send) and `Main.dc.html` (Home card "WhatsApp inbox · 4 unread replies · 2 are assigned to you · Open inbox").

## Global Constraints

- The 24-hour window is measured from the customer's **last incoming** message (`last_inbound_at`). Inside it, free text; outside it, only an `APPROVED` template. The API enforces this, not just the screen.
- Never reply to an unsubscribed contact, except the one STOP confirmation Phase 4 already sends. The composer says "This person unsubscribed. You can't message them."
- Every thread, message and assignment query filters by `workspaceId`; another brand's id → 404.
- Everyone in the brand (Creator, Approver, Admin, Owner) can read, reply, assign and mark done (brief: Inbox is for Creator and Approver). A thread can be assigned only to someone in that brand.
- A webhook message delivered twice (same `wamid`) is stored once. Messages show in the order Meta timestamped them.
- Phone numbers are masked on screen as in the mockup (`+91 ••••• ••210`) except for Admin and Owner, who see the full number. Never log a phone number or message text.
- Free text ≤ 4096 characters. Incoming media (photos, voice notes) shows as "Photo" / "Voice message" / "Document" with no download in this phase.
- Plain English, one main button per screen (Send), shadcn `Select`, touch targets ≥ 44px, controls disabled until `useHydrated()`.
- Migrations are append-only: add `0008` only. No commits unless the user asks.

## Review Focus

1. The window closes while someone is typing: Send of free text after 24 hours → 409 "The free reply window has closed. Choose an approved template instead.", and the typed text stays in the box.
2. A reply whose send outcome is unknown (timeout): the message shows "We couldn't confirm this went out" and is never resent automatically; the person can send again by hand.
3. A customer writes to a number with no thread and no contact (never imported): a thread is still created (no consent needed to answer them inside the window), marked "Not on your contact list"; they are not added to campaign contacts.
4. Two people reply to the same thread at once: both messages go out and both show; assigning while someone else assigns is last-write-wins with an audit row each.
5. A brand is archived, or its WhatsApp number is reassigned to another brand: incoming messages for that number go to the brand that holds it now; an archived brand's threads are hidden and its webhook messages are dropped (200 to Meta, nothing stored).

---

### Task 1: Schema 0008 and storing incoming messages

**Files:** create `packages/db/src/schema/inbox.ts`; modify `packages/db/src/schema/index.ts`; create `packages/core/src/whatsapp/inbox.ts`; modify `apps/api/src/webhooks/meta.ts`; create `packages/shared/src/schemas/inbox.ts`; tests `apps/api/test/webhook-inbox.int.test.ts`.

**Interfaces (produces):**
- `inbox_threads(id, workspace_id, phone, contact_id null, name, status check ('open','done') default 'open', assigned_to null references users, last_inbound_at, last_message_at, last_preview text, unread integer default 0, campaign_post_id null)`, unique `(workspace_id, phone)`, index `(workspace_id, status, last_message_at desc)`.
- `inbox_messages(id, thread_id on delete cascade, direction check ('in','out'), kind check ('text','template','media','unsupported'), body text, template_name, wamid unique null, status check ('pending','sent','delivered','read','failed'), error, sent_by null references users, at timestamptz)`, index `(thread_id, at)`.
- `storeIncoming(db, {workspaceId, phone, name, wamid, at, kind, body}) → {threadId, created: boolean}` in `core/src/whatsapp/inbox.ts`: upsert thread (re-opens a `done` thread, `unread + 1`, `last_inbound_at = at` only if newer, `name` from the WhatsApp profile when the contact has none, `contact_id` when a contact exists, `campaign_post_id` = the post of the latest `whatsapp_sends` row to that phone in the last 7 days), insert message; repeat `wamid` → no change.
- The webhook's `messages[]` handler calls `storeIncoming` for every message, STOP included (STOP is also stored, then Phase 4's unsubscribe runs). `statuses[]` whose `wamid` matches an `inbox_messages` row update it moving forward only (same order rule as Phase 4).
- `ThreadSummary {id, phone, name, status, assignedTo: {id, name} | null, lastMessageAt, preview, unread, windowEndsAt: string | null, unsubscribed: boolean, onContactList: boolean}`, `ThreadDetail = ThreadSummary & {campaign: {postId, title} | null, messages: InboxMessage[]}`, `InboxMessage {id, direction, kind, body, templateName, status, error, sentBy: string | null, at}`. `windowEndsAt = last_inbound_at + 24 h`, null when already past.

- [ ] **Step 1: Failing tests:** a text reply creates a thread with unread 1 and preview; a second reply increments it; a repeated `wamid` changes nothing; a reply to a campaign links the post; a done thread re-opens; a photo is stored as `media` "Photo"; Review Focus 3 and 5.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement; `pnpm db:generate` for `0008` (check `prevId` → `0007`); `pnpm db:migrate`. **Step 4:** tests pass.

### Task 2: Inbox API

**Files:** create `apps/api/src/inbox/{routes,service}.ts`; modify `apps/api/src/app.ts`; tests `apps/api/test/inbox.int.test.ts`.

**Interfaces (produces), all under `/api/workspaces/:slug`, any member:**
- `GET /inbox/threads?tab=open|mine|done&cursor=` → `{threads: ThreadSummary[], nextCursor}` (50 per page, newest message first).
- `GET /inbox/threads/:id` → `ThreadDetail` (last 200 messages) and sets `unread = 0`.
- `GET /inbox/summary` → `{unread: number, assignedToMe: number}` (unread = sum over open threads; assignedToMe = open threads assigned to the caller).
- `POST /inbox/threads/:id/reply {text}`: inside the window and not unsubscribed → `POST {phone-id}/messages {messaging_product:'whatsapp', to, type:'text', text:{body}}` with a live system-user token (Phase 3's `brandAccountToken`), store `out` message `sent` + `wamid`. Outside → 409 `window_closed`. Unknown outcome → stored `failed`, "We couldn't confirm this went out". Rate 30 per minute per user.
- `POST /inbox/threads/:id/template {templateId, params: string[]}`: template `APPROVED`, `checkWhatsappParams` passes; sends as in Phase 4 `runWhatsappSends` (reuse its request builder, exported from `core/src/whatsapp/send.ts` as `templateMessage(template, params, mediaUrl?)`); stored `kind: 'template'`. Works inside or outside the window.
- `PUT /inbox/threads/:id/assign {userId | null}`: user must be a member of this brand (else 400 "That person isn't in this brand."); audit `inbox.assign`.
- `POST /inbox/threads/:id/done` and `/reopen`; audit `inbox.done` / `inbox.reopen`.
- Phones in responses are masked unless the caller can `brand.settings`.

- [ ] **Step 1: Failing tests:** isolation 404; Review Focus 1, 2, 4; unsubscribed → 409 "This person unsubscribed. You can't message them."; template reply outside the window works; assign to a non-member → 400; reading clears unread; creator sees a masked phone, admin the full one; summary counts.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** `pnpm test:integration` passes.

### Task 3: Inbox screen, Home card and menu count

**Files:** replace `apps/web/src/app/(app)/w/[slug]/inbox/page.tsx`; create `inbox/{ThreadList,Thread,Composer}.tsx`, `apps/web/src/lib/inbox.ts`; modify `home/page.tsx`, `apps/web/src/components/Sidebar.tsx` (count next to Inbox); tests `apps/web/test/inbox.test.ts`, e2e `apps/web/e2e/inbox.spec.ts`; extend `e2e/graph-stub.ts` (accepts text sends) and add a helper that posts a signed webhook to the e2e API.

- Layout as `Inbox.dc.html`: tabs Open / Assigned to me / Done with counts; thread list beside the open thread on laptop, list then thread on phone (below 820px, with "← All replies"). The thread URL is `/w/<slug>/inbox/<threadId>`.
- Thread header: name, masked phone, "replied to [Campaign name]" linking to `postPath(slug, postId)`, Assign (shadcn `Select` of brand members, "Not assigned" first), "Mark done" / "Open again".
- Messages: the campaign message first when linked, then in order; outgoing shows who sent it and Sent / Delivered / Read / "Didn't go out: {reason}".
- Composer: inside the window, text box "Your reply" + Send and the note "You can reply in your own words for {N} more hours. After that, only an approved template can be sent." (minutes when under an hour); outside, the note "The free reply window has closed. Choose an approved template instead." with a template `Select` and its blanks (reuse Phase 4's template fields); unsubscribed, the plain sentence and no composer.
- `lib/inbox.ts`: `windowNote(windowEndsAt, now): string`, `maskPhone(e164): string`, `threadBadge(t): string` ("Assigned to you", "Not assigned", "Free reply window closed", "Unsubscribed automatically", "Not on your contact list").
- Polling: the open thread and the list refresh every 15 s while the tab is visible (`document.visibilityState`), and right after Send.
- Home: the mockup's card "WhatsApp inbox · {n} unread replies · {m} are assigned to you · Open inbox" (shown only when the brand has a WhatsApp number), and the unread count beside Inbox in the menu (from `GET /inbox/summary`, server-rendered on each navigation).

- [ ] **Step 1: Failing unit tests** for `windowNote` (21 hours, 40 minutes, closed), `maskPhone('+919876543210') === '+91 ••••• ••210'`, `threadBadge` order of precedence (unsubscribed beats window closed beats assignment).
- [ ] **Step 2: Failing e2e:** a signed stub webhook delivers a reply → Home and menu show 1 unread → open thread, unread clears → send a reply, stub records one text send → assign to another member, they see it under "Assigned to me" → Mark done moves it to Done → a new message from the customer re-opens it; a thread whose window closed shows the template picker; at 390px no sideways scroll and the back link works.
- [ ] **Step 3:** Implement. **Step 4:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm --filter @cap/web build` and the e2e suite pass.

### Task 4: Docs and the gate

**Files:** `CLAUDE.md`, `docs/deploy.md`.

- [ ] `docs/deploy.md` Phase 5 gate: from a team phone that received the Phase 4 test campaign, reply to the brand's number; within a minute it shows in the Inbox with an unread count on Home; answer it from the tool and the phone receives it; assign and mark done; after 24 hours (or using a thread whose window has closed) send an approved template reply. Record in `docs/progress.md`.
- [ ] `CLAUDE.md`: Status row for Phase 5; Screens (Inbox built, thread URL); migrations `0000–0008`; Inbox invariants (window from last incoming message, enforced by the API; replies skip post approval; masking rule); Pending (incoming media not downloadable; no notifications outside the app; no IG/FB comments or DMs, as decided).
