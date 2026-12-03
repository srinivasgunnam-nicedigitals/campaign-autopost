# People and brand access: design

Status: approved 2026-12-03.

## Why

One super admin (the Owner) decides who uses the product and which brands each person gets.
Someone with two brands switches between those two, works in them, and cannot change access or
credentials.

## Goals

- Only the Owner invites people, assigns brands, changes roles and removes access.
- One screen shows every person, their brands and their role in each.
- One invite can cover several brands.

## Not doing

- Tick-box permissions per person.
- Password reset (there is none today; worth doing next).
- Disabling or deleting accounts. Removing all of a person's brands leaves them able to log in
  and see nothing.

## Approaches

- **A. One People screen (chosen).** Most work, includes a migration; one place for access.
- B. Keep each brand's Team card and let only the Owner use it. Small, but three brands means
  three invites and there is no overall view.
- C. Per-person tick-box permissions. Flexible, much more to build and keep track of.

## Roles

Each applies only inside the brands a person is given.

| Role | Can do |
|---|---|
| Creator | create and edit posts and campaigns |
| Approver | also approve and schedule |
| Admin | also change brand name and voice, and check the connection |

Admin loses `team.manage`; no role has it, so only the Owner passes. Meta connection, account
assignment and the self-approval switch stay Owner-only, as today. The "A brand needs at least
one admin" rule is removed, since the Owner can always manage a brand.

## The People screen

At `/owner/people`, linked in the menu as "People", Owner only (anyone else gets the 404 page).

```
People                                              [ Invite person ]

Ravi    ravi@…    Bakery: Creator · Gym: Approver   [Edit access]
Priya   priya@…   No brands                         [Edit access]
        sam@…     Invited: Gym (Creator)            [Send again] [Cancel]
```

- **Invite person:** email, then each brand with a tick and a role. At least one brand.
- **New email:** one invite email. Accepting it creates the account with all the ticked brands.
  Links stay single-use and expire after 7 days. Inviting the same email again replaces the
  earlier invite.
- **Email that already has an account:** the brands are added at once, with no invite to accept,
  and the screen says so. No email is sent. This replaces today's rule that an existing account
  must accept while logged in.
- **Edit access:** the same ticks and roles. Saving takes effect on the person's next click.
  Unticking every brand is allowed.
- Owners are listed as "Owner, all brands" and cannot be edited here.
- Archived brands are not offered.

## Elsewhere

- **Settings → Team** becomes a read-only list of names and roles. The Owner also sees a link to
  People and keeps the self-approval switch.
- The per-brand invite, change-role and remove endpoints are removed, so there is one way in.
- **One super admin:** "Invite another Owner" is removed from Owner tools. `owner:create` on the
  command line stays, as the way back in if the Owner is locked out. Existing Owners are unchanged.
- Posts, approvals and scheduled times made by a person stay when their access is removed.

## Data (migration 0005)

- `invites.kind`: `owner` or `brands`. Today an empty brand means "Owner invite", which must not
  carry over to a multi-brand invite.
- `invite_brands(invite_id, workspace_id, role)`, role limited to the three above.
- One open `brands` invite per email.
- Existing brand invites that were not accepted are cancelled; send them again from People.
  Nothing is deployed yet, so this affects local data only.

## API (Owner only; others get 403)

- `GET /api/people`: people with their brands, plus open invites.
- `POST /api/people/invites` `{email, brands:[{workspaceId, role}]}`: invites, or adds directly
  when the account exists; the reply says which.
- `PUT /api/people/:userId/access` `{brands:[{workspaceId, role}]}`: replaces their brands.
- `POST /api/people/invites/:id/resend`, `DELETE /api/people/invites/:id`.

Every change writes an audit row in the same transaction, per brand affected.

## Must be tested

- A brand Admin, Approver and Creator are refused every People action and see no controls.
- A person sees and switches between only their assigned brands; removal takes effect at once.
- A multi-brand invite grants exactly the ticked brands and roles, once.
- A brand invite can never make someone an Owner.

## After building

Update `CLAUDE.md` (Roles, Invites, Last admin). The project brief still says brand Admins manage
users and should be changed to match, since the brief wins over `CLAUDE.md`.
