# Commissioner tabs: Squares, Bowl Buster and NFL Desperation

Step 2 of the uniform commissioner screens. Step 1, the status strip, is
`2026-12-17-pool-status-strip-and-times-design.md`. The look and the wording follow the prototype
Brandon approved on 2026-12-17 (`~/Documents/DEV/artifacts/commissioner-screens/template.html`).

## Why

Each pool type stacks its cards in its own order, so a commissioner scrolls to find anything. Bowl
Buster's schedule alone is about 4,000 pixels tall. The same four tabs on every type fix both.

## What a commissioner sees

Under the status strip, in the same sheet: `Overview`, `Entries` (`Grid` for Squares), `Games`,
`Settings`.

| Tab | Squares | Bowl Buster | Desperation |
|---|---|---|---|
| Overview | needs you, wins, share link, figures | needs you, top 5, share link, figures | needs you, standings, own entry, share link, figures |
| Entries / Grid | the grid, then people on it, `Add people` | entries card | entries card |
| Games | games and scores | schedule, seeds | schedule and this week's games |
| Settings | reversed digits, link address, test fill (super admin) | let people change picks | the two joining switches |

- A member sees the page as it is today, without tabs. So do the blind draw and golf (steps 4 and 5).
- The tab is in the address (`?tab=games`), so a reload or a bookmark keeps the place. Changing tabs
  does not load anything.
- All four panels stay mounted. Typed text, filters, an open dialog and a running email send survive
  a change of tab.
- A number on a tab: on `Entries` / `Grid`, how many are not verified, until the pool is finished
  (Desperation has no such mark, so no number); on `Games`, how many of the `Needs you` lines are
  about games.

### Needs you

Worked out, never stored (`lib/pools/needs-you.ts`, one pure function per type). Each line has a
button that goes to the right tab, and where the list has a filter for it, turns that filter on. A
finished pool needs nothing.

| Type | Lines |
|---|---|
| Squares | no share link; the grid is empty, or squares still open before the numbers are locked; people not verified; a game that started over 6 hours ago with no final score |
| Bowl Buster | each thing that blocks opening entries; games ESPN changed; the last ESPN check failed; confirmation emails not sent; people who owe a pick (before the lock); entries not verified |
| Desperation | the season schedule is not loaded; players never emailed their link; players who never opened it |

### One wording

| Was | Now |
|---|---|
| Public View URL, Public link, Leaderboard link, Join link | Share link |
| Sync from ESPN (Bowl Buster), Refresh scores (Desperation) | Check scores now |
| Load schedule from ESPN, Re-sync schedule | Load the schedule, Reload the schedule |
| Bulk Assign Squares, Add players by email | Add people |
| Pool Settings, Settings card | Rules for this pool |
| the browser's own pop-up (reversed digits) | the site's dialog |

College Football Squares keeps `Load games from ESPN` / `Update games from ESPN`: that button adds
games and teams and never touches a score.

## Approaches

1. **One client component that draws the header sheet, the tab list and all four panels; each type's
   component hands it the panels (picked).** Live counts (the grid's realtime squares) reach the tabs
   without another reader, and nothing reloads on a change of tab.
2. A route per tab (`/pools/<id>/games`). Lighter pages, but every change of tab is a server round
   trip and every page repeats the header and the permission checks.
3. Tabs inside each card area, below the header. Least change, but the tabs would sit under the fold
   on a phone and would not be one thing across types.

## Parts

- `components/pools/pool-tabs.tsx`: `usePoolTab()` (the tab, kept in the address, and `goTo` for a
  `Needs you` button), `useShow` (how a list takes the filter that button asks for) and `PoolTabs`
  (`tab`, `onTab`, `header`, `tabs`).
- `components/squares/squares-tabs.tsx`: the four tabs of a Squares pool, shared by the single-game and
  the many-game pages. `grid-people-card.tsx` is the list of people under the grid.
- `components/pools/overview.tsx`: `NeedsYou`, `TopList`, `ShareLink`, `Figures`.
- `lib/pools/needs-you.ts`: `squaresNeeds`, `bowlNeeds`, `desperationNeeds`.
- `getBowlData` adds `top`: the first five places once the pool is locked, else null. It comes from
  `loadBoard`, which reads no entry's picks before the lock. The board is read before the games, so
  both show the same scores.
- `pools/[id]/page.tsx` builds the header once and hands it to the three types for a commissioner;
  everyone else gets it in its own sheet, as today.

## Rules kept as they are

- The Squares link address can change until the numbers are locked; Bowl Buster and Desperation
  addresses cannot be changed on the site.
- NFL playoffs, March Madness and single-game Squares show no score entry before the numbers are
  locked. The tab now says so instead of leaving the games out.
- No change to the database, to any API route, or to what a member or a visitor sees, except that
  Desperation's `Join link` card reads `Share link` for members too.

## Not in this step

Commissioners moving into Settings, deleting a pool from Settings, the blind draw, golf, and a
Verified mark for Desperation (it needs a database column: ask first).

## Checks

Unit tests for the needs, the tabs and the overview parts; component tests per type that each thing
is on its tab and nothing is lost; the whole suite, types, lint on changed files and a production
build; then each real pool viewed read-only at 1280 and 375 wide.
