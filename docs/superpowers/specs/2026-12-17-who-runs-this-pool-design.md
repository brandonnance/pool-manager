# Who runs this pool: commissioners move into Settings

Step 3 of the uniform commissioner screens, after the status strip and the tabs
(`2026-12-17-commissioner-tabs-design.md`). The look follows the prototype Brandon approved on
2026-12-17 ("Commissioners move into Settings: the separate members page goes away for pools whose
players have no accounts, along with its invite links").

## Why

Squares, Bowl Buster and Desperation players have no accounts, so the members page only ever lists
commissioners. `Manage members` promises something else, its invite link does not enter anyone as a
player, and in Squares it had no way to add a commissioner at all.

## What a commissioner sees

A card on the `Settings` tab, `Who runs this pool`:

- **Everyone who can run it.** The pool's commissioners and the organization's admins, who run every
  pool in it and were not listed before (in Bowl Buster 2026 one of the two people who run it was
  missing). Each line says which, and `You` on the viewer's own.
- **Remove**, for an organization admin, on a commissioner who is not an organization admin. It takes
  the pool membership away; the person stays in the organization and any entry of theirs stays.
- **Add a commissioner**, for an organization admin: the people already in the organization, one
  `Add` each. Someone who is not in it yet gets an invite link that works once, for 7 days.
- **Asked to help run this pool**: who opened an invite. `Make commissioner` or `Decline`. Overview
  says so too, and the Settings tab carries the number.
- A commissioner who is not an organization admin sees the list and one sentence saying who can
  change it. The database already refuses them (`guard_pool_membership_role`).

Every one of these asks first, in the site's own dialog.

## What goes away for these three types

- The `Manage members` button. `/pools/<id>/members` sends to the Settings tab, so old links work.
- The player invite link. The same `join_links` rows now only bring in a commissioner, and the join
  page says so: `You're invited to help run`.
- `Request to Join` on the pool page, the same trap: it entered nobody.

The blind draw and golf keep the members page until their own steps.

## Approaches

1. **A card on Settings, fed by one loader, written with the browser client as today (picked).** The
   row rules and the role guard already decide who may do what, so no route and no database change.
2. A server route with the service role. One more place to get the permission check right, for nothing
   the database does not already hold.
3. Add by email address. Friendlier, but it tells whoever asks whether an address has an account, and
   it needs a new route and a mail template. Can come later.

## Parts

- `lib/pools/pool-people.ts`: `playersNeedNoAccount(type)` and `poolPeople(rows, viewer)`, the one
  place that decides who is listed, who can be removed and who can be added. Pure.
- `lib/data/pool-people.ts`: `getPoolPeople`, the reads. Null when any of them fails, and the card
  says so rather than showing a short list. Invite tokens are read for an organization admin only.
- `components/pools/who-runs-card.tsx`: the card and its dialogs.
- `lib/data/invite.ts`: `loadInvite`, what an invite link is for, shared by the join page and its preview.
- `needs-you.ts`: `askedNeeds`.

A delete or update the row rules refuse comes back as no rows and no error, so each write asks for
the row back and says so when nothing changed.

## Not in this step

Deleting a pool from Settings (it stays on the organization page), adding by email, the blind draw,
golf, and the organization's own members page.

## Checks

Unit tests for who is listed and who can do what; component tests for each button; the three content
components still show the card on Settings; then each real pool viewed read-only at 1280 and 375.
