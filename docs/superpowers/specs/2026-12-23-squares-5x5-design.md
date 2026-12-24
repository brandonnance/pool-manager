# Squares on a 5×5 grid

Status: approved 2026-12-23 ("Build it"). Size: a medium change. Every kind of Squares pool gets it.

## Why

A 10×10 grid needs 100 names. A 5×5 grid needs 25, so a small group can fill one, mostly for a single game. The suggestion came from outside; the user chose to offer it for every kind of Squares pool, not only One game.

## How a 5×5 pool plays

- 25 squares. Each row and each column carries two of the ten digits, so every score still lands on exactly one square and every square covers four of the 100 digit pairs.
- Numbers are drawn and locked as today, once, by the same button.
- Reverse scoring, quarter scoring, every-score scoring, halftime, live ESPN scores and finishing the pool work as in a 10×10 pool.
- With reverse scoring on, the same square wins both ways on about 11% of digit pairs, against 10% in a 10×10.

## Goals

- One extra question when a pool is made, already answered with 10×10.
- A 10×10 pool behaves exactly as it does today, the running ones included.

## Not doing

- No other sizes, and no changing the size of a pool once it is made.
- No separate pool type on the first screen or on Site Settings.
- No database rule that a square fits its grid (the screens only offer squares that do).

## Approaches

1. **A size on the pool, numbers stored as today (chosen).** The draw still stores ten shuffled digits each way. In a 5×5, positions 0 and 1 are the first row, 2 and 3 the second, and so on: `index = Math.floor(position / 2)`. The draw, the lock, its database guard and the "ten numbers are drawn" check do not change.
2. A new pool type. A second copy of every Squares screen and score rule to keep the same as the first. Rejected.
3. Store five pairs of digits. The same result, but every reader of the numbers has to handle two shapes. Rejected.

## What people see

**Create window**, Squares, under `Which games?`, for every kind:

```
Grid size
[ 10×10                          ]  [ 5×5                            ]
[ 100 squares, one number each way ]  [ 25 squares, two numbers each way ]
```

10×10 is chosen to start with. The Squares card on the first screen says `A grid of squares; the score picks the winner` (it says "A 10×10 grid" today).

**The grid**
- Row and column headers show both digits, smaller first, with a dot between so 2 and 7 never read as 27: `2 · 7`. Before the draw they show `?`.
- On a computer the 5×5 stops growing at 640px wide. On a phone the whole grid fits, so there is no `Zoom` / `Fit` switch.
- A name may take two lines in a 5×5 square before it is cut off.

**Everything that counts squares** says 25 in a 5×5 pool: claimed and available, the status strip, `Needs you`, the super admin's home page, the public list of names, when `Add people` stops being offered.

**Adding people in bulk** and `Fill with made-up names` use the pool's own size.

**Rules for this pool** (Settings) adds the size to its line: `..., 5×5 grid`. The size is shown, not changed.

**Link preview picture**: a 5×5 pool gets a 5×5 drawing.

## How it is built

- **Database:** `sq_pools.grid_size smallint not null default 10 check (grid_size in (5, 10))`. The existing `sq_pools_guard_locked_numbers()` also refuses any change to `grid_size`. Existing table rights cover the new column: signed-out visitors can read it, only whoever runs the pool can write it. Nothing in the change history changes.
- **One rule for the winning square.** `calculateWinningSquarePosition` (`lib/squares/winner-calculation.ts`) takes the grid size. The eight copies of it go away and call it instead: `single-game/score-entry.tsx` (3), `playoff-content.tsx` (2), `single-game-content.tsx`, `public-realtime-grid.tsx`, `public-realtime-games.tsx`. This lands first, on its own, with no change in behavior.
- **The size is always passed, never assumed.** It is a required argument and a required prop with no default, so a place that forgets it does not compile. A small `lib/squares/grid-size.ts` holds the type, `squaresOn(size)` and the header label.
- **Server scoring** (`refresh-scores.ts`, `live-sync.ts`, `game-winners.ts`) and the public page read `grid_size` by name.
- **Counts:** the two `SQUARES_ON_GRID = 100` constants and the other places that write 100 use `squaresOn(size)`.

## How it is checked

- Tests first. For 10×10, all 100 digit pairs, forward and reverse, give the same square as today's formula. For 5×5, every pair lands on one square whose headers show those digits, and every square gets four pairs.
- Before going live, on a copy of the real database: the migration runs, and the new rule gives the same square as every winner already stored for the existing pools.
- On that copy, the database writes of a 5×5 pool's life: made, filled, drawn, scored, finished, and a change of size refused. The copy is a database only, so the site itself cannot run on it.
- The screens, with made-up names on a temporary page and in component tests: one game and many games, commissioner and public.
- What that leaves for after going live: the first real 5×5 pool. The user makes a test one, fills it with made-up names, enters a score, and deletes it. Nothing is created in production without them.
- Screens looked at 1280 and 375 wide, the dot in the headers included.

## Going live

A fresh backup, then the database column (today's site ignores it), then the code. Each needs the user's yes at the time. To undo before anyone has made a 5×5 pool: put the old code back; the column can stay. Once a real 5×5 pool exists the old code would score it wrong, so from then on a problem is fixed forward, or 5×5 is taken off the create window.
