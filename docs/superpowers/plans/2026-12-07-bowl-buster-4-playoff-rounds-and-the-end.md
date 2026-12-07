# Bowl Buster 4: The Later Playoff Rounds and the End of the Pool: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The commissioner can see and fix how each playoff row is matched to ESPN's game, the leaderboard names the winner when the pool is over, and the commissioner can mark the pool finished.

**Architecture:** The sync stays the one place a playoff row is matched; it gains one pass that moves a game to the row its named teams belong to. A hand match is a validated write of `bowl_games.espn_event_id` through the existing `POST /api/bowl/settings`. "Over", the winner and the tiebreak sentence are worked out in `lib/bowl/scoring.ts` and `lib/bowl/board-view.ts` (pure) and only displayed elsewhere. Finishing sets `pools.status = 'completed'`. No table or column is added.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind v4, Supabase (service-role client on the server only), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-04-bowl-buster-design.md`, §12 (and §6.2, §6.8, §11 for what exists).

## Global Constraints

- All paths below are under `frontend/`. Run commands from `frontend/`.
- No database change: no migration, no SQL. Never read `.env.local` or `.mcp.json`, never start or stop a dev server.
- Never edit a file under `src/lib/desperation/`, `src/components/desperation/`, `src/app/desperation/`, `src/app/api/desperation/` or `src/lib/data/desperation.ts`. Before every commit `git diff main --stat -- frontend/src/lib/desperation frontend/src/components/desperation frontend/src/app/desperation frontend/src/app/api/desperation frontend/src/lib/data/desperation.ts` prints nothing. A file shared with other pool types (`src/app/(dashboard)/pools/[id]/page.tsx`, `src/components/pools/*`) changes by the smallest addition.
- `lib/bowl/scoring.ts` is the only place a point, a total, a rank, "over" or a winner is worked out. No component re-derives one.
- Nothing about a person (name, email, private token, `entrant_id`) is sent to a browser by the board or put in a preview. Entry names only. No entry name in link-preview text or images.
- Named design tokens only (`ink`, `paper`, `desk`, `rule`, `ledger`, `stamp`, `hl-*`) and `components/brand/*`; no raw Tailwind palette classes, no nested cards, no colored side borders.
- Every commissioner control works at 375px wide: no sideways scroll, tap targets at least 44px tall.
- All displayed times are Central (the existing `fmtCT` / `fmtDayCT` helpers).
- User-facing copy is given verbatim in each task; use it exactly.
- Tests: `npm run test:run` (whole suite), `npx tsc --noEmit`, `npx eslint <changed files>`. Use the row builders in `src/lib/bowl/__tests__/helpers.ts` and the patterns of the neighbouring test file.
- Commit messages start `Bowl Buster: ` and end with the trailer `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. **ESPN is down or slow when the commissioner opens `Match by hand` or confirms a match.** Nothing is written; the dialog says `Could not reach ESPN. Try again.` (Task 2 route test, Task 3 component test).
2. **Two people match the same ESPN game to two different rows at the same moment.** No two rows end up holding one game; the second is refused (Task 2 route test).
3. **ESPN names a team that is not one of the twelve seeds, or teams from two different sides, in a playoff game.** The sync moves nothing; the existing held-change rules apply (Task 1 tests).
4. **The pool is over with no entries, or with a voided championship.** No crash: no winner line with no entries; with a voided championship the winner is by points alone and no tiebreak sentence shows (Task 4 tests, Task 6 card test).
5. **A finished pool.** The board and the private link still load, show the winner, and make no ESPN call (Task 6 tests).

---

### Task 1: The sync moves a playoff game to the row its teams belong to

**Files:**
- Modify: `src/lib/bowl/sync.ts` (`planSync`)
- Test: `src/lib/bowl/__tests__/sync.test.ts`

**Interfaces:**
- Consumes: `slotForEvent(round, teamIds, seeds)` (`lib/bowl/bracket.ts`), `detachedSlotPatch(round)`, `syncedFields`, `storedOf` (all in `sync.ts`).
- Produces: no new export. `planSync` keeps its signature; its `updates` still hold at most one entry per row id.

**The rule (spec §12.4, "The teams overrule the match").** For a playoff event `g` in ESPN's list, `want(g)` is `slotForEvent(g.round, ids of the teams ESPN names, seeds)`: a slot, or null when no team is named, a named team is not a seed, or the named teams belong to two slots.

1. A row holding `g` gives it up when `want(g)` is a slot other than the row's `bracket_slot`. This is true with or without entries and with entries open or closed.
2. The row `want(g)` points at gives up its own game `h` too, when `h` is in ESPN's list and names no team (a match no team backs). A row whose game names a team that belongs to it keeps its game.
3. Every game given up is then matched like any unmatched playoff game. A row that gave a game up counts as unmatched, and the fields for a game arriving on such a row are worked out against no stored teams and no stored held change (`{ ...storedOf(row), home: null, away: null, pending: null }`), so nothing is held as a team change.
4. A row that gave its game up and received none gets `detachedSlotPatch(round)`. A row that received one gets `detachedSlotPatch(round)` overlaid with the new game's fields, as one update.
5. The championship never moves (`want` is always `F`). A bowl is never involved.

- [ ] **Step 1: Write the failing tests** in `sync.test.ts`, in a new `describe('planSync: the teams overrule the match')`. Build a pool with confirmed seeds 1..12 and the eleven slot rows; `entryCount` 5 and `entries_open` true unless stated.

```ts
it('moves a semifinal game to the other row when ESPN names a team from that row\'s side', ...)
// SFA holds event E1 (no stored teams), SFB unmatched. ESPN: E1 home = the 2 seed.
// → SFA's update has espn_event_id null, kickoff_at null, home_team null; SFB's update has espn_event_id 'E1',
//   home_team = the 2 seed, pending_change null.
it('leaves the wrongly matched row unmatched when the other game names no team yet', ...)
// SFA holds E1, SFB holds E2, neither with stored teams. ESPN: E1 home = the 3 seed, E2 names nobody.
// → SFB's update has espn_event_id 'E1' with the 3 seed; SFA's update has espn_event_id null.
it('swaps two games matched to each other\'s rows, holding neither as a team change', ...)
// SFA holds E1 (stored home = the 2 seed), SFB holds E2 (stored home = the 1 seed). ESPN: E1 home = 2 seed, E2 home = 1 seed.
// → SFA's update: espn_event_id 'E2', home_team = 1 seed, pending_change null. SFB's: 'E1', 2 seed, pending_change null.
it('does not take a game from a row a named team backs', ...)
// SFA holds E1 (no teams), SFB holds E2 (stored home = the 2 seed). ESPN: E1 home = the 3 seed, E2 home = the 2 seed.
// → SFB keeps espn_event_id 'E2'; SFA's update has espn_event_id null.
it('moves a quarterfinal the same way', ...)
// QFA holds E5 (no stored teams), QFB unmatched. ESPN: E5 home = the 2 seed → QFB gets E5, QFA is detached.
it('moves nothing when a named team is not one of the twelve seeds', ...)      // espn_event_id unchanged on every row
it('moves nothing when the named teams belong to two different rows', ...)    // espn_event_id unchanged; the held team change still raised as before
it('never moves the championship', ...)
it('writes at most one update per row', ...)                                  // ids in plan.updates are unique in every case above
```

- [ ] **Step 2: Run** `npx vitest run src/lib/bowl/__tests__/sync.test.ts` → the new cases FAIL.
- [ ] **Step 3: Implement the rule in `planSync`**, before the existing loop over `mapped`, as its own commented pass; extend the attach branch so a row that gave its game up is treated as unmatched. Keep every existing test passing.
- [ ] **Step 4: Run** the file → PASS; then `npm run test:run`, `npx tsc --noEmit`, eslint on the changed files.
- [ ] **Step 5: Commit** `Bowl Buster: the sync moves a playoff game to the row its teams belong to`.

---

### Task 2: Matching by hand on the server, and the Sync button takes the claim

**Files:**
- Create: `src/lib/bowl/slot-match.ts`
- Modify: `src/app/api/bowl/settings/route.ts`, `src/app/api/bowl/sync/route.ts`, `src/lib/bowl/server.ts` (`lazySyncBowlPool`)
- Test: `src/lib/bowl/__tests__/slot-match.test.ts` (new), `src/app/api/bowl/__tests__/commissioner-routes.test.ts`, `src/lib/bowl/__tests__/commissioner.test.ts` or wherever `lazySyncBowlPool` is tested today

**Interfaces:**
- Consumes: `slotForEvent`, `fetchPostseason`, `mapBowlEvent`, `MappedBowlGame` (`lib/bowl/espn.ts`), `asSeeds`, `detachedSlotPatch`, `BowlGameRow` (`lib/bowl/sync.ts`), `syncBowlPool`, `requireBowlCommissioner`.
- Produces:

```ts
// lib/bowl/slot-match.ts (pure, client-safe: no server import)
export interface SlotOption { espnEventId: string; name: string; kickoffAt: string; kickoffTbd: boolean; teams: string[] } // teams: abbreviations ESPN names, away first; [] when none
export const MATCH_ERRORS = {
  notFound: 'Game not found.',
  notPlayoff: 'Only a playoff game is matched by hand.',
  alreadyMatched: 'This game is already matched. Unmatch it first.',
  notListed: 'ESPN does not list that game for this round. Refresh and try again.',
  takenElsewhere: 'That ESPN game is already matched to another row.',
  wrongSide: 'ESPN names a team from another part of the bracket in that game.',
  backedByTeams: 'This game is matched by its teams. It cannot be unmatched.',
  espnDown: 'Could not reach ESPN. Try again.',
} as const
/** ESPN playoff games of the row's round that no row of the pool holds and whose named teams do not belong to another row; by kickoff, then name. [] for a bowl row or a matched row. */
export function slotOptions(row: BowlGameRow, games: BowlGameRow[], mapped: MappedBowlGame[], seeds: Partial<Seeds>): SlotOption[]
export type MatchPlan = { ok: true; espnEventId: string } | { ok: false; status: 400 | 404 | 409; error: string }
export function planMatch(args: { games: BowlGameRow[]; gameId: string; espnEventId: string; mapped: MappedBowlGame[]; seeds: Partial<Seeds> }): MatchPlan
/** A playoff row other than the championship that holds an ESPN game and has no team named: a match no team backs. */
export function canUnmatch(row: Pick<BowlGameRow, 'round' | 'espn_event_id' | 'home_team' | 'away_team'>): boolean
export type UnmatchPlan = { ok: true; patch: ReturnType<typeof detachedSlotPatch> } | { ok: false; status: 400 | 404 | 409; error: string }
export function planUnmatch(args: { games: BowlGameRow[]; gameId: string }): UnmatchPlan

// lib/bowl/server.ts
export const MANUAL_SYNC_CLAIM_TTL_MS = 15_000
export const SYNC_BUSY_ERROR = 'A sync is already running. Try again in a few seconds.'
/** Take the pool's sync claim when it is free or older than `claimTtlMs`. */
export async function claimBowlSync(admin: Admin, bowlPoolId: string, now: Date, claimTtlMs?: number): Promise<'claimed' | 'busy' | 'error'>
```

`planMatch` statuses: `notFound` 404; `notPlayoff` 400; every other refusal 409. It refuses in this order: game missing, bowl row, row already matched, ESPN game missing from `mapped` or of another round or a bowl, ESPN game held by another row, `slotForEvent` of its named teams is a slot other than this row's.

**New `POST /api/bowl/settings` actions** (document them in the route's header comment):
- `slot_options { gameId }` → `200 { options: SlotOption[] }`. Fetches ESPN (`fetchPostseason(auth.bowlPool.season_year)`, mapped with `mapBowlEvent`); a fetch failure → `502 { error: MATCH_ERRORS.espnDown }`.
- `match_slot { gameId, espnEventId }` → fetch ESPN (502 as above), `planMatch`, then write `espn_event_id` on the row with the write itself requiring `espn_event_id` still null (no row written → `409 alreadyMatched`). `bowl_games` has `unique (bowl_pool_id, espn_event_id)`: a unique violation on this write (Postgres error code `23505`) answers `409 takenElsewhere` and nothing is written. Then run `syncBowlPool` (a failure is not an error of the match) and answer `200 { success: true, synced: boolean }`.
- `unmatch_slot { gameId }` → `planUnmatch`, then write the patch with the write itself requiring `home_team` and `away_team` still null (no row written → `409 backedByTeams`). `200 { success: true }`.

**The Sync button.** `lazySyncBowlPool` calls `claimBowlSync` (its behavior, including the default 60-second claim and the `claimTtlMs` option, does not change). `POST /api/bowl/sync` calls `claimBowlSync(admin, bowlPoolId, new Date(), MANUAL_SYNC_CLAIM_TTL_MS)` first: `'busy'` → `409 { error: SYNC_BUSY_ERROR }`; `'error'` → `500 { error: 'Sync failed' }`; `'claimed'` → today's behavior.

- [ ] **Step 1: Write the failing tests.**

```ts
// slot-match.test.ts
it('lists the round\'s ESPN playoff games no row holds, by kickoff', ...)               // two unmatched semifinal events → both, earlier first; teams [] when unnamed
it('leaves out a game another row holds, a game of another round and a bowl', ...)
it('leaves out a game whose named team belongs to another row, and keeps one whose team belongs to this row', ...)
it('lists nothing for a bowl row or a matched row', ...)
it('planMatch accepts a listed, free game of the row\'s round', ...)                   // { ok: true, espnEventId }
it('planMatch refuses each bad case with its message and status', ...)                 // one assertion per MATCH_ERRORS line used by planMatch
it('canUnmatch is true only for a matched playoff row with no team named, never the championship', ...)
it('planUnmatch returns the detached patch for such a row and refuses a row with a team (409 backedByTeams)', ...)
// commissioner-routes.test.ts
it('slot_options returns the options and answers 502 when ESPN fails', ...)
it('match_slot writes the event id, syncs, and replies { success: true, synced: true }', ...)
it('match_slot writes nothing when ESPN fails (502)', ...)
it('match_slot answers 409 when the row was matched since the page loaded', ...)        // the guarded write returns no row
it('match_slot answers 409 takenElsewhere when the write hits the unique constraint (error code 23505)', ...)
it('match_slot still replies success with synced false when the sync after it fails', ...)
it('unmatch_slot writes the detached patch, and answers 409 when a team was named since', ...)
it('every new action is refused for a non-commissioner', ...)                           // same assertion the file makes for the other actions
it('POST /api/bowl/sync answers 409 with SYNC_BUSY_ERROR while another sync holds the claim, and syncs when it is free', ...)
// lazySyncBowlPool's existing tests keep passing unchanged
```

- [ ] **Step 2: Run** the two test files → the new cases FAIL.
- [ ] **Step 3: Implement** `slot-match.ts`, the three actions, `claimBowlSync`, and the sync route change.
- [ ] **Step 4: Run** the files → PASS; then `npm run test:run`, `npx tsc --noEmit`, eslint on the changed files.
- [ ] **Step 5: Commit** `Bowl Buster: a playoff game can be matched to ESPN by hand; the Sync button waits its turn`.

---

### Task 3: The schedule card shows each playoff match and matches by hand

**Files:**
- Modify: `src/components/bowl/bowl-games-card.tsx`
- Create: `src/components/bowl/slot-match-dialog.tsx`
- Test: `src/components/bowl/__tests__/commissioner-cards.test.tsx`

**Interfaces:**
- Consumes: `SlotOption`, `canUnmatch`, `MATCH_ERRORS` (`lib/bowl/slot-match.ts`); the settings actions of Task 2; `placeholderSlotLabel` (`lib/bowl/bracket.ts`); `fmtCT` / `fmtDayCT`; the card's own `postJson`, `refresh`, `rowError` / `setRowError`, and its existing dialog pattern.
- Produces: `export function SlotMatchDialog(props: { bowlPoolId: string; game: BowlGameRow; onClose: () => void; onMatched: (synced: boolean) => void }): JSX.Element`

**What the card does** (playoff rows only, in both the stacked phone layout and the table layout, before and after the lock):
- A matched row (`espn_event_id` set) keeps showing ESPN's name and kickoff as today, and adds the muted line `Matched to an ESPN game.`
- An unmatched row shows `Not matched to an ESPN game yet. It matches by itself once ESPN names a team in it.` and an outline button `Match by hand`.
- A row for which `canUnmatch` is true also has an outline button `Unmatch`. It posts `unmatch_slot`; a refusal shows as the row's inline error (the card's existing row-error line); then the card refreshes.
- `Match by hand` opens the dialog. Title: `Match by hand: <placeholderSlotLabel of the row's slot>`. It posts `slot_options` when it opens and shows `Loading ESPN's games…` meanwhile. Each option is a full-width choice at least 44px tall reading `<name> · <kickoff, Central>` (`time TBD` in the card's existing way when `kickoffTbd`), with ` · <teams joined with " vs ">` when ESPN names any. One can be chosen at a time (`role="radio"` in a `radiogroup`, or native radios). No options: `ESPN lists no unmatched game for this round.` A failed load: the reply's `error` text (so `Could not reach ESPN. Try again.`) and a `Try again` button. Under the list, muted: `If this turns out wrong, the app moves the game to the right row once ESPN names a team in it.` Buttons: `Match` (disabled until an option is chosen, and while saving) and `Cancel`. A refused match shows the reply's `error` in the dialog and keeps it open.
- After a match: the dialog closes, the card refreshes, and a toast says `Matched to ESPN's game.` when `synced`, else `Matched. Press Sync to fill in the date.`
- The Sync button's `409` shows the reply's text in the toast it already uses for a failed sync (no change needed beyond a test).

- [ ] **Step 1: Write the failing tests** (mock `fetch` as the file already does).

```tsx
it('says a matched playoff row is matched and an unmatched one is not, with Match by hand only on the unmatched one', ...)
it('shows no match line or button on a bowl row', ...)
it('opens the dialog, lists ESPN\'s games with Central kickoff, and enables Match only once one is chosen', ...)
it('posts match_slot with the chosen game and says "Matched to ESPN\'s game." on success', ...)
it('says "Matched. Press Sync to fill in the date." when the reply has synced false', ...)
it('shows "Could not reach ESPN. Try again." with a Try again button when the options fail to load, and loads them on Try again', ...)
it('says "ESPN lists no unmatched game for this round." when there is none', ...)
it('keeps the dialog open and shows the reason when the match is refused', ...)
it('shows Unmatch only on a matched playoff row with no team named, posts unmatch_slot, and shows a refusal on the row', ...)
it('shows the busy message when Sync answers 409', ...)
```

- [ ] **Step 2: Run** `npx vitest run src/components/bowl/__tests__/commissioner-cards.test.tsx` → the new cases FAIL.
- [ ] **Step 3: Build** the dialog and the card changes.
- [ ] **Step 4: Run** the file → PASS; then `npm run test:run`, `npx tsc --noEmit`, eslint on the changed files.
- [ ] **Step 5: Commit** `Bowl Buster: the schedule card shows each playoff game's ESPN match and matches one by hand`.

---

### Task 4: "Over", the winner, and a bowl that never played stops being next (pure)

**Files:**
- Modify: `src/lib/bowl/scoring.ts`, `src/lib/bowl/board-view.ts`, and the callers of `nextGames` / `boardColumns` (`src/components/bowl/board/bowl-board.tsx`, `game-strip.tsx` if it calls them)
- Test: `src/lib/bowl/__tests__/scoring.test.ts`, `src/lib/bowl/__tests__/board-view.test.ts`

**Interfaces:**
- Produces:

```ts
// scoring.ts
/** True when a championship game is among `games` and every game is voided or final. Pass only games that count. */
export function poolOver(games: Array<Pick<ScoreGame, 'round' | 'status' | 'voided'>>): boolean
export interface Outcome {
  winnerIds: string[]                 // every entry in 1st place, in standings order
  points: number                      // their total
  tiebreak: { title: number } | null  // set when the tiebreaker separated the winner(s) from another entry level on points
}
/** null until `poolOver(games)`, and with no entries. */
export function outcome(games: ScoreGame[], entries: ScoreEntry[]): Outcome | null

// board-view.ts
/** The winner banner's two lines. `entries` are the board's entries. */
export function winnerLines(o: Outcome, entries: Array<Pick<ScoreEntry, 'id' | 'name' | 'tiebreaker'>>): { headline: string; detail: string | null }
export function nextGames(games: BoardGame[], n: number, now: Date): BoardGame[]
export function boardColumns(games: BoardGame[], focusId: string | null, now: Date): BoardColumn[]
```

`outcome` reads places from `standings(games, entries)` and nothing else. `tiebreak` is set only when `titleTotal(games)` is not null and at least one entry with the winners' total is not in 1st place.

`winnerLines` copy, with points through `plain` (the real minus sign):
- one winner: headline `Winner: <name> · <points> points`
- two: `Winners: <a> and <b> · <points> points`; three or more: `Winners: <a>, <b> and <c> · <points> points`
- detail, one winner and `tiebreak`: `On the tiebreaker: guessed <their tiebreaker>, the game had <title>.`
- detail, several winners and `tiebreak`: `On the tiebreaker: the game had <title> points.`
- otherwise detail is null

`nextGames` also leaves out a scheduled game whose `kickoffAt` is more than `LIVE_WINDOW_AFTER_MS` (8 hours, `lib/bowl/sync.ts`) before `now`. A game with no kickoff is unaffected. Callers pass the `now` they already use for the in-play check, or `new Date()`.

- [ ] **Step 1: Write the failing tests.**

```ts
// scoring.test.ts
it('poolOver is false while any game is scheduled or in progress', ...)
it('poolOver is false when no championship game is among the games', ...)
it('poolOver is true when every game is final or voided, a voided championship included', ...)
it('outcome is null until the pool is over, and null with no entries', ...)
it('outcome names the single entry in 1st place with its points and no tiebreak', ...)
it('outcome sets tiebreak when two entries are level on points and one is closer to the title total', ...)   // title 48; guesses 51 and 60 → winnerIds = [the 51 entry], tiebreak { title: 48 }
it('outcome names every entry level on points and equally close on the tiebreaker', ...)                    // guesses 45 and 51, title 48 → two winnerIds, tiebreak null when no third entry shares the total
it('outcome sets tiebreak for co-winners when a third entry level on points is further away', ...)
it('outcome with a voided championship is by points alone: tied entries all win, tiebreak null', ...)
// board-view.test.ts
it('winnerLines for one winner: "Winner: Aunt Jo · 42 points", detail null', ...)
it('winnerLines uses the real minus sign for a negative total', ...)
it('winnerLines for two and for three winners joins the names with "and"', ...)
it('winnerLines for one winner on the tiebreaker: "On the tiebreaker: guessed 51, the game had 48."', ...)
it('winnerLines for several winners on the tiebreaker: "On the tiebreaker: the game had 48 points."', ...)
it('nextGames skips a scheduled game that kicked off more than 8 hours ago and keeps one 7 hours ago', ...)
it('boardColumns never shows a game as next once it is 8 hours past its kickoff', ...)
```

- [ ] **Step 2: Run** the two files → the new cases FAIL.
- [ ] **Step 3: Implement**, and pass `now` from the callers.
- [ ] **Step 4: Run** the files → PASS; then `npm run test:run`, `npx tsc --noEmit`, eslint on the changed files.
- [ ] **Step 5: Commit** `Bowl Buster: the scoring code knows when the pool is over and who won; a bowl that never played stops being next`.

---

### Task 5: The winner on the leaderboard, the private link and the link preview

**Files:**
- Create: `src/components/bowl/board/winner-banner.tsx`
- Modify: `src/components/bowl/board/bowl-board.tsx`, `src/lib/bowl/board.ts` (`EntryStanding`, `entryStandings`), `src/components/bowl/my-entries.tsx`, `src/lib/bowl/server.ts` (new `isBowlPoolOver`), `src/app/bowls/[slug]/page.tsx` (stamp and `generateMetadata`), `src/app/bowls/[slug]/opengraph-image.tsx`
- Test: `src/components/bowl/__tests__/bowl-board.test.tsx`, `src/components/bowl/__tests__/my-entries.test.tsx`, `src/lib/bowl/__tests__/board.test.ts`, `src/app/bowls/[slug]/__tests__/page.test.tsx`

**Interfaces:**
- Consumes: `poolOver`, `outcome`, `Outcome` (Task 4, `scoring.ts`); `winnerLines` (Task 4, `board-view.ts`). `Board.games` holds only games that count (`assembleBoard` filters `included`), so it is passed to both as is.
- Produces:

```ts
// board.ts
export interface EntryStanding { rank: number; total: number; of: number; won: boolean } // won: the pool is over and this entry is a winner
// server.ts
/** Whether every counted game of the pool is final or voided with the championship among them. false when the read fails. */
export async function isBowlPoolOver(admin: Admin, bowlPoolId: string): Promise<boolean>
// winner-banner.tsx
export function WinnerBanner(props: { headline: string; detail: string | null }): JSX.Element
```

**What shows:**
- **Board.** When `outcome(board.games, board.entries)` is not null, `WinnerBanner` shows above the search box and table, under the counts line: the headline in the page's display type, the detail under it in muted text, inside one bordered `paper` sheet with a `hl-*` highlight on the headline (no nested card). It is a `<section aria-label="Final result">`. Names wrap inside it at 375px (five winners with 60-character names must not push the page sideways). The banner follows the live board, so it appears without a reload when the last game goes final.
- **Page stamp.** The locked page's `<Stamp>Locked</Stamp>` reads `Final` once the board's pool is over.
- **Private link.** The line `3rd of 116 · 42 points` gains ` · Winner` for an entry with `won`.
- **Link preview.** `generateMetadata`: when the pool is locked and `isBowlPoolOver`, the description is `Final standings are up.` (still `noindex`). The image: subtitle `Final standings`, stamp `Final`, the entry count as today. No entry name in either.

- [ ] **Step 1: Write the failing tests.**

```tsx
// bowl-board.test.tsx (extend the fixture so every game is final, with a championship)
it('shows no result while a game is still to play', ...)
it('shows "Winner: <name> · <points> points" in a region labelled "Final result" once every game is final', ...)
it('adds the tiebreaker sentence when the tiebreaker decided it', ...)
it('names every winner when entries are level on points and on the tiebreaker', ...)
it('shows no result when the pool is over with no entries', ...)
// board.test.ts
it('entryStandings marks the winner as won only once the pool is over', ...)
// my-entries.test.tsx
it('adds " · Winner" to the standing line of an entry that won, and not to the others', ...)
// page.test.tsx
it('describes a finished pool as "Final standings are up." and stays noindex', ...)
it('keeps "The leaderboard is up: every entry and every pick, scored live." while games remain', ...)
it('stamps the locked page Final once the pool is over', ...)
```

- [ ] **Step 2: Run** the four files → the new cases FAIL.
- [ ] **Step 3: Build** the banner, the standing flag, `isBowlPoolOver` (one read of the pool's `bowl_games` columns `round, status, voided, included`, counted rows only, `poolOver` on them), and the preview changes.
- [ ] **Step 4: Run** the files → PASS; then `npm run test:run`, `npx tsc --noEmit`, eslint on the changed files.
- [ ] **Step 5: Commit** `Bowl Buster: the leaderboard, the private link and the preview say who won`.

---

### Task 6: Finishing the pool

**Files:**
- Modify: `src/app/api/bowl/settings/route.ts` (`finish_pool`), `src/lib/data/bowl.ts` (`finish`), `src/components/bowl/bowl-content.tsx`, `src/components/bowl/bowl-settings-card.tsx`, `src/lib/bowl/entry-rules.ts` (`bowlStatusTag`), `src/lib/bowl/board.ts` (`loadBoard`), `src/app/(dashboard)/pools/[id]/page.tsx` (the one background-refresh line, and the header tag if its type needs it)
- Test: `src/app/api/bowl/__tests__/commissioner-routes.test.ts`, `src/components/bowl/__tests__/commissioner-cards.test.tsx`, `src/lib/bowl/__tests__/entry-rules.test.ts`, `src/lib/bowl/__tests__/board.test.ts`

**Interfaces:**
- Consumes: `poolOver`, `outcome` (`scoring.ts`), `winnerLines` (`board-view.ts`), `loadBoard` (`board.ts`), `PoolStatusTag`'s existing `completed` look.
- Produces:

```ts
// lib/data/bowl.ts: BowlDashboardData gains
finish: { over: boolean; headline: string | null; detail: string | null } // headline/detail: winnerLines once over, null with no entries or when the board could not be read
// lib/bowl/entry-rules.ts
export const NOT_OVER_ERROR = 'The pool is not over yet. Every game must be final or voided.'
export function bowlStatusTag(pool, poolStatus, now): { status: 'draft' | 'open' | 'locked' | 'completed'; label: string } // poolStatus 'completed' → { status: 'completed', label: 'Final' }
```

**Behavior:**
- **`finish_pool`** (`POST /api/bowl/settings`, document it in the header comment): reads the pool's games; when `poolOver` of the counted rows (`included`) is false → `409 { error: NOT_OVER_ERROR }`. Otherwise sets `pools.status` to `'completed'` for `auth.pool.id` (admin client) and answers `200 { success: true }`. A pool already completed answers success and writes nothing.
- **`getBowlData`**: `finish.over` from the games it already reads. When over, it calls `loadBoard(admin, slug)` and fills `headline` / `detail` from `outcome` + `winnerLines`; a thrown error or a non-locked reply leaves them null (log a fixed phrase, never a token or an email).
- **Settings card.** Its `Entries` line reads `Final` in place of `Locked` when `poolStatus` is `'completed'`. When `finish.over`, a new section under it, heading `Result` (the card's small uppercase label style):
  - the headline and, when present, the detail; with no headline and `entryCount` 0: `No entries were in when picks locked.`
  - not yet completed: a `Finish the pool` button and the muted text `Marks the pool finished so it can be archived. Scores stop updating from ESPN.` The button opens a confirmation: title `Finish the pool?`, body `This cannot be undone. Scores stop updating from ESPN, so wait until the final score is right.`, buttons `Finish the pool` and `Cancel`. Confirming posts `finish_pool`; a refusal shows in the toast the card already uses; then the page refreshes.
  - completed: the text `Finished.` and no button.
- **Header tag.** A completed Bowl Buster pool's tag reads `Final` with the generic completed look.
- **No ESPN call for a finished pool from a page load.** `loadBoard` skips both the live sync and the background refresh when `found.pool.status === 'completed'`; the commissioner's pool page skips its background refresh when the pool's status is `'completed'`. The commissioner's Sync button still works.
- A completed pool is still `locked` for every reader: the board, the private link and the commissioner page behave as after the lock.

- [ ] **Step 1: Write the failing tests.**

```ts
// commissioner-routes.test.ts
it('finish_pool answers 409 with NOT_OVER_ERROR while a counted game is unfinished, and writes nothing', ...)
it('finish_pool ignores a dropped bowl that never played', ...)
it('finish_pool sets pools.status to completed once every counted game is final or voided', ...)
it('finish_pool on a completed pool answers success and writes nothing', ...)
it('finish_pool is refused for a non-commissioner', ...)
// commissioner-cards.test.tsx
it('shows no Result section while games remain', ...)
it('shows the winner and "Finish the pool" once the pool is over, and posts finish_pool only after the confirmation', ...)
it('says "No entries were in when picks locked." when the pool is over with no entries', ...)
it('shows "Finished." and no button, and "Final" in the Entries line, once the pool is completed', ...)
// entry-rules.test.ts
it('bowlStatusTag reads Final with the completed look for a completed pool', ...)
// board.test.ts
it('loadBoard returns the locked board for a completed pool without syncing or queueing a refresh', ...)   // even with a game "in play" by the clock
```

- [ ] **Step 2: Run** the four files → the new cases FAIL.
- [ ] **Step 3: Build** the action, the data, the card section, the tag and the two sync guards. Grep `status` under `src/lib/bowl`, `src/app/bowls` and `src/app/api/bowl` and confirm nothing else treats a pool that is not `'open'` as unlocked or missing after the lock; report what you checked.
- [ ] **Step 4: Run** the files → PASS; then `npm run test:run`, `npx tsc --noEmit`, eslint on the changed files.
- [ ] **Step 5: Commit** `Bowl Buster: the commissioner finishes the pool once every game is final`.
