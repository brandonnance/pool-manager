# Change history

Step 4 of the super admin work. **Status: approved and built on 2026-12-17, for the super admin only. Goes live
the same day on his go-ahead.**

## Why

On 2026-12-17 Brandon saw squares change from not verified to verified and asked who did it. The site could not
say. Several people now run pools (Brandon, Drew, Derek), and nothing records who changed what.

## What he gets

- **Latest changes** on the home page: the last eight, newest first, with `See all`.
- **A History page** (`/admin/history`): every change, by day, narrowed by pool or by person.
- Each line is a sentence: who, what, which pool, when. `Drew marked 3 squares verified: Pat Jones`.
  Opening a line shows the old and new value where there is one.

It starts empty. Nothing from before it is switched on can be recovered.

## What is recorded

Only a change made by someone signed in.

| Where | Changes |
|---|---|
| Every pool | created, deleted, archived, moved to another step, who runs it, invite links made or turned off |
| Squares | names added, changed or removed; Verified; numbers locked; settings; scores typed by hand; a game left out |
| Bowl Buster | entries opened or closed; games dropped, added or voided; seeds; Verified; a name or email fixed; a link turned off; an entry removed |
| Desperation | people added, removed or turned off; a link emailed again; settings |
| Site | organizations, their admins, deactivated accounts, which pool types are offered |

Not recorded: players' picks and anything else done from a private link; scores that come from ESPN; a private link,
token or password, ever. The blind draw and golf get the "Every pool" row only, until their own screens are redone.

## Approaches

- **The database records it (picked).** A trigger on each table above writes the line in the same step as the change,
  so no screen can forget to, today or later, and the two can never disagree.
- Each screen writes its own line: no triggers, but dozens of places write, a new one is easily forgotten,
  and a browser would need permission to write history, so a line could be forged.
- Read it from Supabase's own logs: they are kept too briefly and do not say who.

## How

- Reuse the empty `audit_log` table. Make it server-only like the entry tables (no policy, no privilege for `anon` or
  `authenticated`); only the super admin's pages read it, after their own check. Add `actor_name`, `pool_name` and
  `org_name`, copied at the time, and drop the two links to `pools` and `organizations`, so the line survives a
  deletion. The two delete buttons stop clearing it.
- One trigger function, once per statement rather than per row, so adding 40 names is one line. Each table names the
  columns it records. A new column is left out until someone lists it.
- **It can never stop a save.** Any error inside the trigger is swallowed and logged: a missing line is better than a
  commissioner who cannot lock the numbers.
- Who: `auth.uid()` for a write from a screen. A server route writes with the service key, which is nobody, so the five
  that change something recorded for a commissioner or admin (`bowl/settings`, `bowl/entrants`, `desperation/settings`,
  `desperation/entries`, `admin/users`) pass the person along (`createAdminClient({ actor })`, sent as a request
  header). The trigger trusts that header only from the service key, and a signed-in person is always recorded as themselves. No person means no line, which is what keeps
  ESPN updates and players out.
- What follows from a change is not a second line: the picks a dropped game clears, the reset after new seeds, the
  invites sent to people just added. Those writes name nobody. The Squares `Sync now` button saves ESPN's score as the
  site too, so a score under someone's name was always typed by them.
- A run of the same box ticked within ten minutes reads as one line, and a deleted pool or organization takes its
  clean-up into its own line. A line keeps at most 100 old and new values; its count is always the real one.
- No trigger on picks, weekly scores, winners or any other table that feeds a score.
- What a line says is worked out when it is shown (`lib/history/lines.ts`, pure), so better wording fixes old lines too.

## Order

1. Migration written with its rollback in the file, and tried on a restored copy of the real database on Brandon's Mac
   (`check-restore.sh --keep`): every kind of change, a forced failure inside the trigger, and the rollback.
2. The code goes live first (the delete buttons and the routes work with or without the triggers; until step 3 the
   card says the changes could not be read).
3. Fresh backup, then the migration, on Brandon's yes. Then one harmless change to see its line appear.

## Not in this build

Undo. Alerts. Letting commissioners see their own pool's history, unless Brandon asks for it: it can be added later
without another database change.
