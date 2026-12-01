# CLAUDE.md

Guidance for AI coding agents working in this repo. The full product brief (approved 2026-12-01)
is the Claude Doc "Campaign Auto-Posting Platform – Project Brief":
https://claude.ai/artifact/C3v1Df5APmJn9nHQgKLaPN. This file holds the decisions from it that
code must respect. When the two disagree, the brief wins; update this file.

## What this is

An internal web dashboard for our team, posting for **several brands we manage**. Per post:
a creator uploads media, AI drafts captions and hashtags in the brand's voice, an approver
signs off, and the worker publishes to Instagram, Facebook and WhatsApp at the scheduled time.
Nothing is published until an approver says yes. Target: upload to scheduled post in about
two minutes, for a non-technical person.

It is a **standalone product**: its own repo, its own VPS and subdomain, its own database,
storage, queue and logins. It shares no code, data, accounts or infrastructure with aivastra.

## Decisions (do not re-open without the user)

| Area | Decision |
|---|---|
| Tenancy | One **workspace per brand**. A person can belong to several and switches with a brand switcher on every screen. Every query is scoped to the current workspace. Outside companies signing up is out of scope, but don't design it out. |
| Roles | Per workspace: Creator (upload, edit), Approver (approve, schedule), Admin (accounts, brand settings, users). Above all brands: Owner (creates workspaces, connects Meta accounts, invites people by email). |
| Approval | A creator cannot approve their own post unless the Owner allows it for that workspace. One approval covers every platform in the post. Editing after approval sends it back for approval. WhatsApp sends show an estimated cost before approval. Audit trail of who approved what. |
| Stack | All TypeScript. Next.js + shadcn/ui dashboard, Fastify API, BullMQ on Redis worker, Postgres 16, MinIO (S3-compatible, must give temporary public links Instagram can fetch). |
| Hosting | One VPS of its own, Docker Compose, Caddy for HTTPS on its own subdomain, India data centre. Nightly backups copied off the VPS. |
| Logins | Email + password built into our backend. People join by email invite. |
| AI | Built from scratch in TypeScript (Phase 2); no prior module exists. Claude, Gemini or OpenAI behind one setting. English only. Never publishes on its own. Returns: summary of what it sees, per-platform copy, two alternative captions for the approver to pick, list of issues. |
| Guardrails | Hashtags trimmed to Instagram's limit (5) keeping brand + campaign tags; caption/hook length limits; banned words and risky claims flagged; creative-vs-brief mismatch flagged; one automatic AI retry, the rest to the human. |
| A/B | No split testing (organic posts can't be split through the API). Alternatives are a choice for the approver. |
| Clicks | Meta insights + UTM tags added to campaign links. No link shortener. |
| Meta access | Standard Access (no App Review) for assets in our Business portfolio or shared with our system user. Phase 1's first task verifies this on one real brand; fallback is moving the brand's assets into our portfolio. Long-lived system-user token, encrypted at rest, daily health check. |
| WhatsApp | Each brand: its own number (never one used by another product), templates, opt-in list, Meta payment method. Contacts imported by CSV (phone, name, consent date, consent source); rows without consent date rejected; numbers normalised to E.164; each import kept as the consent record. |
| Inbox | Per brand. Replies arrive via Meta webhook (verify signature) as threads; unread count on Home. Free text inside the 24-hour window, approved template after. Assign + mark done. STOP unsubscribes automatically and confirms. No IG/FB comments or DMs yet. |
| Reliability | A missed post is retried and the team alerted, never silently dropped. Limits kept in one settings file; read live limits from the API where Meta exposes them. |

## Screens (Phase 0 mockups are the target)

Home, New post, Review, Calendar, Inbox, Settings. Plain words on screen ("Post time", not
"cron"); one main button per screen; AI warnings as plain sentences; cancel or undo until a post
goes live; works on laptop and phone. Agreed mockups live in `docs/mockups/`.

## Roadmap

0 Mockups → 1 Foundations (brand access check, Meta setup, workspaces and roles, dashboard shell)
→ 2 AI drafts → 3 Publishing (FB + IG, calendar, retries) → 4 WhatsApp campaigns, CSV contacts,
analytics → 5 WhatsApp inbox → Later (LinkedIn, best-time hints, more languages, contact signup
page). Each phase ends with a check on real accounts. One implementation plan per phase in
`docs/superpowers/plans/`.

## How to work here

- Secrets (Meta tokens, AI keys) only in environment variables, never in code or logs.
- Build one phase at a time, test-first, and review each change before merging.
- Out of scope for now: LinkedIn, non-English captions, paid ad boosting, WhatsApp Channels
  (unofficial tools break WhatsApp's terms), selling to other companies.
