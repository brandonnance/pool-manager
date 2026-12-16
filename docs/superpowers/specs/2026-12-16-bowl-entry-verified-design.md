# Bowl Buster: a Verified checkbox per entry

Approved by Brandon 2026-12-16. A small change: design and build steps in one file.

## Why
Squares, March Madness and Golf give a commissioner a "verified" mark per entry. It tells the
commissioner who is squared away, and keeps every word about money off the site. Bowl Buster has none,
so Drew keeps the list by hand.

## What
- One checkbox **per entry**, in the Entries card on the commissioner's pool page. A person stays one row;
  the Entries column lists their entry names, each with its checkbox. Not per person: on 2026-12-15 one
  person had two entries settled and one not.
- An unchecked entry says `Unverified` beside its name. A checked one shows the check alone.
- A count at the top (`53 of 61 verified`) and a `Not verified only` switch. With it on, a person shows when
  any of their entries is unchecked, with all of their entries.
- A new entry starts unverified. It can be changed at any time, before or after the lock.
- Below `lg` the same checkboxes sit under the person's name (the 375px rule).

## Not
- No effect on scoring, picks, places, the lock or any email.
- Never in anything a player can load: not the board, the private link, the submit reply, an image or an email.
- No wording about money, in the page, the code's user-facing text or a reply.

## Approaches
1. **A checkbox per entry inside the person's row** (chosen): Resend and Manage act on a person, so a person is the row.
2. One row per entry: the name, email and both buttons repeat for nothing.
3. One checkbox per person: cannot show a person with some entries settled.

## Build
1. Database: `bowl_entries.verified boolean not null default false`
   (`docs/migrations/2026-12-16-bowl-entry-verified.sql`). `bowl_entries` has RLS on and no policies, so only the
   admin client reads it. Applied before the code that reads it goes live; the running code ignores it.
2. `POST /api/bowl/entrants` action `set_verified { entryId, verified: boolean }`: 400 when not a boolean or no id,
   404 when the entry is not in this pool, updates only `verified`, filtered on the entry and the pool.
3. `getBowlData`: each entry carries `verified`.
4. `bowl-entrants-card.tsx`: the list, the count, the switch. The box changes at once and goes back with a message
   if the save fails. With the switch on, checking an entry makes the row leave, so the message offers Undo.

## Review focus
- Two boxes checked quickly: both save, neither flips back.
- A double tap on one box sends one request.
- A failed save puts the box back and says which entry.
- Another commissioner's change shows after a refresh.
- The public board, private link and submit reply do not carry `verified`.
