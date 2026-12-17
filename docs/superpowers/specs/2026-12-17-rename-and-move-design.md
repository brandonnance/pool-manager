# Renaming, and moving a pool

Step 5, the last of the super admin work. Asked for on 2026-12-17 ("Start it").

## Why

No screen could rename a pool or an organization, or move a pool to another organization. Each took a change made by
hand in the database.

## What it does

| | Who | Where |
| --- | --- | --- |
| Rename a pool | whoever runs it | `Name and organization` on the pool's Settings tab; `Manage` on the super admin's home page |
| Rename an organization | its admins | the organization's page |
| Move a pool | the super admin | the same two places as renaming a pool |

Blind draw and golf have no Settings tab, so the card is at the foot of their page.

A new name is trimmed, loses invisible characters, and is 1 to 80 characters. The share link, private links and sent
emails do not change.

## What a move changes

Only who runs the pool. Entries, picks, scores, winners and every link hang off the pool, not the organization.

An organization's admins run every pool in it without being on its list. So a move would silently take the pool from
some people (Bowl Buster 2026 has only Brandon on its list; Drew runs it as an admin of Drewsbracket). The dialog says,
for the organization picked:

- who starts running it (that organization's admins),
- who would stop, each with a ticked `Keep ... as a commissioner`.

Everyone approved in the pool also becomes a member of the new organization, as the database already does when someone
joins a pool. Without it their pool page would name no organization. Nobody leaves the old one.

## Approaches

- **One server route for the move (picked):** it checks for the super admin, adds the people first and moves last, so a
  failure part way leaves the pool where it was and can be tried again.
- The browser does the three writes: the database allows it, but the follow-up would fill the change history.
- A database function: all or nothing, but needs a migration for something done a few times a year.

## How

- `lib/pools/names.ts` (the rule for a name), `components/rename-button.tsx` (pools and organizations; a browser write,
  since the row rules already hold who may).
- `lib/pools/move-pool.ts` (pure: who starts, who stops), `lib/data/move-pool.ts`, `GET` and `POST
  /api/admin/move-pool`, `components/pools/move-pool-button.tsx`, which asks for the organizations when it is opened.
- The move names the organization the screen showed (`fromOrgId`) and is refused if the pool is no longer in it.
- In the change history the rename, the move and each person kept are lines by the super admin. People added to the
  organization along the way are not.

No database change.
