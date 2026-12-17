# One status strip for every pool, and times in the viewer's own zone

Approved by Brandon 2026-12-17 ("Build both"), from the clickable prototype of the same day. First step of the
uniform commissioner screens. Tabs, the members page, the blind draw merge and the golf redesign come later.

## Why
- How a pool moves from one status to the next is not obvious, even to the person who designed it. Each type hides
  the button in a different card under a different name, and NFL Desperation has no way to finish at all, so it could
  never be archived.
- The label is often wrong: a blind draw says "Accepting entries" only after nobody can enter, Squares says "Draft"
  with 70 names on the grid, and Desperation says "Accepting entries" in Week 15.
- Times are written in Central, which is not the convention people expect.

## Part 1: the status strip
Four words, everywhere: **Setting up, Accepting entries, In progress, Finished.**

- `lib/pools/pool-step.ts` is the one rule for which of the four a pool is in. The pool page, the dashboard and the
  organization page all use it. `pools.status` stays as stored; nothing migrates.

| Type | Setting up | Accepting entries | In progress |
|---|---|---|---|
| Squares | no name on the grid | a name on the grid | numbers locked |
| Bowl Buster | entries closed, before the lock | entries open | past the lock |
| NFL Desperation | draft, or no schedule loaded | until Week 1 locks | after that, even if late players may still join |
| Blind draw | no entries | someone is in | the draw has run |
| Golf | stored `draft` | stored `open` | stored `locked` |

  Finished is stored `completed` in every type.
- The strip sits under the pool's name: the four steps, a line for where things stand, a line for what moves it on and
  when, and the one button that does it. What has to happen first is listed. Every button asks first in the site's own
  dialog (no browser pop-ups). Members see the four steps only.
- Buttons: Squares `Lock the numbers`; Bowl Buster and Desperation `Open entries` / `Close entries`; blind draw
  `Run the draw`; every type `Finish the pool`, then `Archive` (and `Bring it back`).
- The old copies go away: Lock Numbers and Complete Pool (Squares), Open/Close entries and Finish (Bowl Buster
  settings card), Open pool (Desperation join card), the draw and Complete Pool buttons on the blind draw hub.
- **New:** Desperation `Finish the pool` (`POST /api/desperation/settings { pool_status: 'completed' }`), refused
  until the season's last week and Week 18 are both final. Finishing closes joining; private links, boards and
  standings keep working.
- Golf no longer finishes itself when the first round 4 score arrives: it stays In progress until the commissioner
  finishes it. A golf pool already finished stays finished.
- The "N members" line leaves the header (Desperation showed 2 with 57 players in); the strip's first line counts what matters.

### Differences from the prototype
- Golf opens from its setup page, as today; the strip links there. Golf is off site-wide, and opening it needs the
  setup page's checks.
- A blind draw starts accepting with its first entry. It has no separate "Open entries" step.
- Bowl Buster with entries closed before the lock reads Setting up, with "Entries are closed for now", because a label
  that says Accepting entries would be false.
- No "Go there" links yet: they point at tabs that do not exist.

## Part 2: times
- On screen: the viewer's own time zone, with a short zone name wherever a time stands alone (`Sun, Dec 20 at 1:00 PM ET`).
  Day headings follow the same zone.
- Where one zone has to serve everyone (emails, link preview images, link preview text, and the page before the browser
  takes over): **Eastern**.
- `lib/display-time.ts` holds the formats, each taking the zone as a required argument. `useViewerZone()` gives the
  zone: Eastern on the server and in the first browser render, then the viewer's, so the two renders always match.
  `<LocalTime>` is the same thing for a server page.
- **The rules do not move.** `POOL_TIMEZONE` (Central) still decides the Desperation lock, noon Central on Sunday.
  It stops being used for display. A test pins the lock instant.
- A game whose time ESPN has not set keeps its ESPN date, whatever the viewer's zone.

## Approaches
1. **One rule file plus one strip component fed by each type's facts** (chosen): the words, order and buttons cannot drift apart.
2. A strip per pool type: more freedom, and the same drift as today.
3. Store the new status in the database: a migration on live pools for something that can be worked out.

## Not
- No database change. No change to scoring, picks, locks or who may do what.
- No way to un-finish a pool (as today).
