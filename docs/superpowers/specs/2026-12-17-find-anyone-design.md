# Find anyone

Step 3 of the super admin work, approved by Brandon on 2026-12-17 from the home page mockup
(`docs/superpowers/specs/2026-12-17-site-home-design.md`).

## Why

Most players have no account. To answer "is this person in, did they get their link?" the super admin
has to open each pool and search its own list. One box on the home page should answer it.

## What it does

- A `Find anyone` card on the super admin's home page, under `Is it working?`. On a phone it comes above
  the pools, or it would be three screens down. Two letters or more; results as you type. Archived pools count too,
  and say so.
- It looks at names, email addresses and Bowl Buster or golf entry names. Every word typed must match.
- One result per person, matched by email across Bowl Buster, Desperation, the blind draw, golf and accounts.
  Squares (and the 2026 blind draw) have only a name, so those are their own results, marked
  `Name only, no email`, and are never joined to a person with an email: two people can share a name.
- Under each person, one line per pool: how they are in it, when they last opened their private link (or that the
  email never went out, or that the link is off), and a link. Organization roles and commissioner roles show too.
- The link opens that pool's Entries (or Grid) tab with the list filtered to the person. The blind draw and golf
  have no such list, so the link opens the pool.

## Rules

- Super admin only, checked by the route before anything is read (`POST /api/admin/people`). POST, so what was
  typed is never in an address or a log.
- The link to a list carries an id (`?tab=entries&person=<id>`), never a name or an email. It is an entrant's, an
  entry's or a square's id, which opens nothing by itself. A private link or its token is never read.
- No pick and no score is read.
- If any list cannot be read the search says so. It never shows a short result as if it were everything.

## Approaches

- **Read the people lists and match in code** (picked): a few hundred short rows, one rule with tests, and it can
  gather all of a person's pools by email after a match on any one of them.
- Match in the database, table by table: less to read, but a second round is needed to gather the other pools, and
  what is typed has to be escaped for each filter.
- A combined people table: fastest, but it needs a database change and can drift.

## Not in this build

Changing anything from a result. Email history beyond the dates the site already keeps.
