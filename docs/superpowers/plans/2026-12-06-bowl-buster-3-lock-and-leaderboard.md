# Bowl Buster Plan 3 — Lock, Scoring and Leaderboard — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the first kickoff on, `/bowls/<slug>` stops being an entry sheet and becomes the pool's public board: every entry and every pick, a leaderboard scored by margin of victory that counts live games as if they ended now, a full sheet of all picks, search, and "your entries". Scores come from ESPN with nobody pressing a button.

**Architecture:** Nothing about scoring is stored. One pure module (`lib/bowl/scoring.ts`) turns games + picks into points, totals and ranks; the server uses it for tests and the private page, the browser uses the same module on one board payload, so two people can never see different standings from the same data. One server function (`loadBoard`) is the only path that reads other entries' picks, and it reads none before the lock. The board page polls one public GET route; that route drives the ESPN refresh (at most once per 30 seconds per pool while a game is in play). No database change.

**Tech Stack:** Next.js 16 App Router, TypeScript, Tailwind v4 (project tokens), Supabase (Postgres, service-role client), vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-04-bowl-buster-design.md` (read it first): rules 1–6, 8–10, 12, 13; §6.6, §6.7; the Fri 12-11 row of §7. The agreed look and behavior is the mock `.superpowers/mocks/bowl-buster-leaderboard-mock.html`: read its lines 11–116 (styles) and 117–135, 138–305 (markup and behavior). **Never read its lines 8–10 or 137** (embedded fonts and data, 100 KB+ each).

**This is plan 3 of 4.** Plans 1 and 2 are built and live on production (commit `0d2e3f4`). Not in this plan: assigning a playoff event to a slot by hand, checking semifinal matching against the real feed, the winner banner at the end of the pool (plan 4).

**Decided here, where the spec is silent or this plan differs from it** (the designer's calls; each is surfaced to Brandon with the plan):

1. **The lock never moves once it has passed.** Voiding the first game, or ESPN moving its kickoff, cannot reopen the pool or hide the board again.
2. **The board shows entry names only.** No person's name, email, private link or internal person id is ever sent to a browser by the board.
3. **A turned-off person's entries stay on the board.** Turning a person off only stops their private link.
4. **A pick that is not one of the game's two teams:** in a bowl it is no pick and scores 0 (rule 8). In a playoff game it is an eliminated team and loses that game's margin (rule 3). A voided game scores 0 for everyone and shows as void.
5. **Ties share a place** (1, 1, 3). The tiebreaker orders tied entries only once the championship is final; the scoring code does this now, the winner banner is plan 4.
6. **The full sheet ends with a tiebreaker column.** After the lock everything about an entry is public.
7. **Refresh:** the board asks for new data every 30 seconds while a game is in play (from 10 minutes before a kickoff until that game is final), every 5 minutes otherwise, and not at all while the tab is hidden. ESPN is asked at most once per 30 seconds per pool however many people are watching.
8. **"Out" shows before the game is played** (a playoff pick on a team already eliminated), since scoring already knows it. Spec §7 lists this display under a later date; it costs nothing extra here.
9. **No control for overriding the lock time.** The lock is the first counted kickoff.
10. **The private link after the lock** shows each entry's place and points and a button to the board, and marks those entries as "yours" on that device.

## Global Constraints

- Work on branch `bowl-buster`. Never push, merge, or touch `main` without Brandon's go-ahead: a push to `main` deploys to production.
- **No database change in this plan.** No migration, no new column, function, policy or index. If a task seems to need one, stop and report: Brandon requires a database snapshot before any schema change.
- **NFL Desperation is live mid-season and must not change.** No file under `frontend/src/lib/desperation/`, `frontend/src/components/desperation/`, `frontend/src/app/desperation/`, `frontend/src/app/api/desperation/`, or `frontend/src/lib/data/desperation.ts` is edited. Importing from them is fine. No `nd_*` table is read for writing or changed. Before every commit this prints nothing:
  `git diff main --stat -- frontend/src/lib/desperation frontend/src/components/desperation frontend/src/app/desperation frontend/src/app/api/desperation frontend/src/lib/data/desperation.ts`
- **Shared files change by addition only** (`components/brand/*`, `pools/[id]/page.tsx`, `lib/share-metadata.ts`, `lib/og/*`). A new option on a shared component must leave every existing caller's output unchanged.
- The dev server and tests talk to the **production** Supabase project. Never touch `bb_teams`, `nd_*`, `mm_*`, `sq_*`, `gp_*`.
- **Subagents never run SQL, never handle credentials, never read or print `.env.local` or `.mcp.json`, and never start or stop the dev server.** Database setup for manual checks is marked "Controller".
- `bowl_entrants`, `bowl_entries`, `bowl_picks`, `bowl_games`: RLS on, no policies. Only `createAdminClient()` reads them, and only in server code.
- **Before the lock, nothing about any entry other than the viewer's own reaches a browser except the pool's entry count.** `loadBoard` is the only reader of other entries' picks and returns no entries before the lock.
- **After the lock the board payload holds, per entry, exactly: `id`, `name` (the entry name), `tiebreaker`, `picks`.** Never `entrant_id`, a person's name, an email or a token, in the payload, a log line or an image.
- **One scoring implementation.** Points, totals, ranks, eliminated teams and what-ifs come from `lib/bowl/scoring.ts` everywhere (server, browser, tests). No component re-derives a point value.
- A bowl pick counts only while its team is one of the game's two current teams (`missingPicks` / `owedPicks` state the rule; `scorePick` applies it).
- All displayed times are Central (`POOL_TIMEZONE`, `lib/bowl/format.ts`). Negative numbers are written with a real minus sign, U+2212 (`−7`), as the mock does.
- UI follows `DESIGN.md`: named tokens only (`ink`, `ink-muted`, `paper`, `paper-shade`, `desk`, `rule`, `rule-strong`, `ledger`, `stamp`, `hl-yellow`, `hl-green`, `hl-pink`, …), `components/brand/*`, no nested cards, no colored side borders, 12px text floor, 44px touch targets on phones. The mock's colors map to tokens: winning chip `hl-green`, losing chip `hl-pink`, your entries `hl-yellow`, live dot `stamp`.
- The board works at 375px wide with no sideways page scroll (the full sheet scrolls inside its own box) and uses the window's full width on a desktop.
- No new email is sent by anything in this plan.
- On this machine prefix Node network commands with `NODE_USE_SYSTEM_CA=0`.
- From `frontend/`: `npx vitest run <file>` while working, `npm run test:run` once before a task's last commit, `npx tsc --noEmit`, `npx eslint <changed files>` (lint only what you changed; the whole-repo lint has old errors elsewhere). Output pristine.
- Commit messages end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. **Someone asks for the board before the lock, or reads the payload after it looking for people.** Before the lock the route answers 403 and the page shows the sheet or a notice, with no entry read from the database; after it, no key of the payload is a person's name, email, token or entrant id. → Task 3, Steps 1 and 4.
2. **The first game is voided, or ESPN moves its kickoff, after the lock.** The pool stays locked: the sync plan leaves `lock_at` alone, so the board stays up and no entry can be changed. → Task 2, Step 1.
3. **An entry's champion loses in the quarterfinals.** That entry loses the margin of the semifinal and of the final it has that team in, shown crossed out, not 0 and not skipped; a bowl pick never re-made after a team swap scores 0. → Task 1, Steps 1 and 3 (the 2025 replay).
4. **ESPN is down or slow while a game is live.** The route still answers with the last stored scores, the page keeps the last board it had and says when scores were last updated, and a slow reply never stacks a second request on top of the first. → Task 3, Step 1; Task 5, Step 1.
5. **Ties and search.** Twenty entries on the same points all show the same place and the next entry shows place 21; a search result keeps its true place; an entry marked as yours appears once under "Your entries" and once in the list with the same numbers; a 60-character entry name does not push the points off a 375px screen. → Task 1, Step 1; Task 4, Step 1; Task 5, Step 1.

---

## File Structure

```
frontend/src/lib/bowl/
  scoring.ts         new, pure: gameResult, scorePick, eliminatedTeams, standings, titleTotal      (Task 1)
  sync.ts            planSync never moves a passed lock; gamesInPlay, liveSyncDue                  (Task 2)
  server.ts          lazySyncBowlPool takes a claim length                                         (Task 2)
  board.ts           new: Board types, assembleBoard (pure), loadBoard (the one reader)            (Task 3)
  board-view.ts      new, pure: columns, chips, split, focus lines, search, poll delay, wording    (Task 4)
frontend/src/app/api/bowl/board/route.ts              new: GET, public after the lock              (Task 3)
frontend/src/components/bowl/board/
  use-board.ts, use-my-entries.ts                     new hooks                                    (Task 5)
  bowl-board.tsx, game-strip.tsx, board-table.tsx, focus-panel.tsx, pick-chip.tsx                  (Task 5)
  full-sheet.tsx                                      new                                          (Task 6)
frontend/src/app/bowls/[slug]/page.tsx                locked branch renders the board              (Task 5)
frontend/src/app/bowls/[slug]/e/[token]/page.tsx, components/bowl/my-entries.tsx   after the lock  (Task 7)
frontend/src/app/bowls/[slug]/opengraph-image.tsx, page metadata                    after the lock (Task 7)
frontend/src/components/bowl/bowl-settings-card.tsx   the link reads as the leaderboard            (Task 7)
CLAUDE.md, docs/superpowers/specs/2026-12-04-bowl-buster-design.md                                 (Task 7)
```

---

### Task 1: The scoring module

**Files:**
- Create: `frontend/src/lib/bowl/scoring.ts`
- Test: `frontend/src/lib/bowl/__tests__/scoring.test.ts`, `frontend/src/lib/bowl/__tests__/scoring-replay-2025.test.ts`

**Interfaces:**
- Consumes: `Round` from `./bracket`. Nothing else: this file has no I/O and no import from `./sync` or `./server`, so the browser can import it.
- Produces:

```ts
export interface ScoreGame {
  id: string
  round: Round                                   // 'bowl' | 'r1' | 'qf' | 'sf' | 'final'
  status: 'scheduled' | 'in_progress' | 'final'
  voided: boolean
  home: { id: string } | null
  away: { id: string } | null
  homeScore: number | null
  awayScore: number | null
}
export interface Hypo { home: number; away: number }
export interface GameResult { homeScore: number; awayScore: number; margin: number; winnerId: string | null; live: boolean }
/** null when the game is voided, has a team missing, is scheduled (and no hypo), or has a null score. With `hypo`, its scores are used and live is true. */
export function gameResult(g: ScoreGame, hypo?: Hypo): GameResult | null
/** Losers of final, non-voided playoff games. */
export function eliminatedTeams(games: ScoreGame[]): Set<string>
export type PickTone = 'win' | 'lose' | 'even' | 'pending' | 'out' | 'none' | 'void'
export interface PickScore { points: number | null; tone: PickTone; dead: boolean }
export function scorePick(g: ScoreGame, pick: string | undefined, eliminated: ReadonlySet<string>, hypo?: Hypo): PickScore
export interface ScoreEntry { id: string; name: string; tiebreaker: number; picks: Record<string, string> } // game id -> team id
export interface Standing { entryId: string; total: number; base: number; rank: number; baseRank: number }
/** Both teams' points in the final-round game once it is final and not voided; else null. */
export function titleTotal(games: ScoreGame[]): number | null
/** One row per entry, sorted by rank, then name (localeCompare), then id. */
export function standings(games: ScoreGame[], entries: ScoreEntry[], hypo?: Record<string, Hypo>): Standing[]
```

`scorePick` rules, in this order:

| Case | points | tone | dead |
|---|---|---|---|
| game voided | 0 | `void` | false |
| no pick | 0 if the game has a result, else null | `none` | false |
| bowl, both teams known, pick is neither | as "no pick" | `none` | false |
| playoff, pick is dead (both teams known and pick is neither, or pick is in `eliminated` and is not a team in this game) | −margin if the game has a result (0 when margin is 0), else null | `lose` with a result, else `out` | true |
| no result yet | null | `pending` | false |
| result with margin 0 | 0 | `even` | false |
| pick is the winner | +margin | `win` | false |
| otherwise | −margin | `lose` | false |

`standings`: `total` sums `points` over every game with a result; `base` sums only results with `live` false. `rank` orders by `total`, `baseRank` by `base`, both highest first; equal values share a place and the next place skips (1, 1, 3). When `titleTotal` is not null, entries equal on points are ordered by `|tiebreaker − titleTotal|`, smallest first, and still share a place when that is equal too. `hypo` maps a game id to scores to pretend; it affects `total` and `rank` only.

- [ ] **Step 1: Write the failing unit tests** in `scoring.test.ts`. Build games with a small local factory. Cover, each as its own `it`:

```ts
// gameResult
expect(gameResult(g({ status: 'scheduled' }))).toBeNull()
expect(gameResult(g({ status: 'final', homeScore: 31, awayScore: 24 }))).toEqual({ homeScore: 31, awayScore: 24, margin: 7, winnerId: 'H', live: false })
expect(gameResult(g({ status: 'in_progress', homeScore: 3, awayScore: 10 }))).toMatchObject({ margin: 7, winnerId: 'A', live: true })
expect(gameResult(g({ status: 'final', homeScore: 20, awayScore: 20 }))).toMatchObject({ margin: 0, winnerId: null })
expect(gameResult(g({ status: 'final', homeScore: 31, awayScore: 24, voided: true }))).toBeNull()
expect(gameResult(g({ status: 'final', homeScore: 31, awayScore: 24, away: null }))).toBeNull()
expect(gameResult(g({ status: 'scheduled' }), { home: 10, away: 0 })).toMatchObject({ margin: 10, winnerId: 'H', live: true })
// scorePick: one assertion per row of the table above, including
expect(scorePick(bowlFinalBy7, 'H', none)).toEqual({ points: 7, tone: 'win', dead: false })
expect(scorePick(bowlFinalBy7, 'A', none)).toEqual({ points: -7, tone: 'lose', dead: false })
expect(scorePick(bowlFinalBy7, 'X', none)).toEqual({ points: 0, tone: 'none', dead: false })   // swapped-out team, never re-picked
expect(scorePick(bowlFinalBy7, undefined, none)).toEqual({ points: 0, tone: 'none', dead: false })
expect(scorePick(semiFinalBy14, 'X', none)).toEqual({ points: -14, tone: 'lose', dead: true }) // eliminated team's game
expect(scorePick(semiScheduledNoTeams, 'X', new Set(['X']))).toEqual({ points: null, tone: 'out', dead: true })
expect(scorePick(quarterScheduledHostOnly, 'HOST', new Set(['X']))).toEqual({ points: null, tone: 'pending', dead: false })
expect(scorePick(voidedFinal, 'H', none)).toEqual({ points: 0, tone: 'void', dead: false })
// eliminatedTeams: losers of final playoff games only; never a bowl loser, never from a live or voided game
// standings
//  - live game counts in total, not in base; rank and baseRank differ accordingly
//  - 20 entries on the same total all have rank 1 and the 21st has rank 21
//  - with the title game final, two entries level on points are ordered by distance from the title total; equal distance shares the place
//  - with the title game not final, the tiebreaker changes nothing
//  - hypo on one game changes total and rank and leaves base and baseRank alone
//  - sorted by rank, then name, then id
```

- [ ] **Step 2: Run them and see them fail.** `npx vitest run src/lib/bowl/__tests__/scoring.test.ts` → FAIL (module not found).

- [ ] **Step 3: Write the 2025 replay test** in `scoring-replay-2025.test.ts`. Use `rows2025` and `seeds25` from `./helpers` (the real 2025–26 postseason, every game final) and map each row to a `ScoreGame` with a local `toScoreGame(row)` (`asTeam` from `../sync`). The expected numbers must not come from `scoring.ts`:
  - **Bowls oracle:** an entry that picks the home team in every bowl. Expected bowl points = a plain `reduce` over the fixture's bowl events of `home_score − away_score`, written in the test.
  - **Playoff oracle:** write the eleven 2025 playoff games as a literal table in the test (slot, away abbr and score, home abbr and score, copied by hand from `fixtures/espn-postseason-2025-final.json`), and assert that table against `rows2025` so a copying mistake fails loudly. Then three bracket entries, each with its expected playoff points written as an explicit sum of signed margins in a comment and as the number:
    1. the bracket that actually happened (every pick right): the sum of all eleven margins;
    2. **a champion that lost in the quarterfinals:** right through round one, then that team picked in its quarterfinal, semifinal and the final: it loses the quarterfinal's margin, and the margins of the semifinal and the final it was picked in (`dead: true` on both);
    3. every round-one underdog (seeds 9–12) picked to win out as far as the bracket allows.
  - Assert `standings` ranks these entries in the order their totals imply, and that with the title game final a fourth entry level on points with entry 1 but with a closer tiebreaker ranks above it.

- [ ] **Step 4: Implement `scoring.ts`** to the interfaces and the table. No dependency beyond the `Round` type.

- [ ] **Step 5: Run both test files** → PASS. Then `npm run test:run`, `npx tsc --noEmit`, `npx eslint src/lib/bowl/scoring.ts src/lib/bowl/__tests__/scoring*.ts`.

- [ ] **Step 6: Commit** `Bowl Buster: scoring module (margin of victory, live totals, ranks, tiebreaker) with a 2025 replay`.

---

### Task 2: The lock holds, and scores refresh while games are on

**Files:**
- Modify: `frontend/src/lib/bowl/sync.ts` (`planSync`'s lock decision near its end; new exports), `frontend/src/lib/bowl/server.ts` (`lazySyncBowlPool`)
- Test: `frontend/src/lib/bowl/__tests__/sync.test.ts`, `frontend/src/lib/bowl/__tests__/commissioner.test.ts` (or wherever `lazySyncBowlPool` is tested today: find it with grep and add there)

**Interfaces:**
- Consumes: `planSync(pool, existing, mapped, now, entryCount)`, `lazySyncBowlPool(admin, bowlPoolId, deps)`, `CLAIM_TTL_MS` (60 s), `BACKGROUND_SYNC_STALE_MS`.
- Produces:

```ts
// sync.ts
export const LIVE_SYNC_STALE_MS = 30_000
export const LIVE_WINDOW_BEFORE_MS = 10 * 60_000
export const LIVE_WINDOW_AFTER_MS = 8 * 60 * 60_000
type PlayRow = Pick<BowlGameRow, 'included' | 'voided' | 'status' | 'kickoff_at'>
/** True when some included, non-voided game is in progress, or is not final and kicked off (or kicks off) between now − 8 h and now + 10 min. */
export function gamesInPlay(games: PlayRow[], now: Date): boolean
/** gamesInPlay, and the pool's last sync is null or older than LIVE_SYNC_STALE_MS. */
export function liveSyncDue(pool: Pick<BowlPoolRow, 'last_synced_at'>, games: PlayRow[], now: Date): boolean
// server.ts: SyncDeps gains `claimTtlMs?: number` (default CLAIM_TTL_MS); the claim is free once older than that.
```

- `planSync` rule added: when `pool.lock_at` is set and `now >= lock_at`, the returned `lockAt` is `null` (leave it alone), whatever the earliest included kickoff now is.

- [ ] **Step 1: Write the failing tests.**

```ts
// sync.test.ts, describe 'planSync: a lock that has passed never moves'
// Build on rows2025 / pool25 from helpers. now is after pool.lock_at.
it('leaves lock_at alone when the first game was voided after the lock', ...)      // existing rows with the earliest bowl voided → plan.lockAt === null
it('leaves lock_at alone when ESPN moves the first kickoff after the lock', ...)   // mapped copy with the earliest bowl's kickoff_at +1 day → plan.lockAt === null
it('still moves lock_at before the lock when the first kickoff changes', ...)      // now before lock_at → plan.lockAt is the new earliest kickoff
// describe 'gamesInPlay / liveSyncDue'
it('is true for an in-progress game whatever its kickoff', ...)
it('is true from 10 minutes before a kickoff', ...)            // kickoff = now + 9 min → true; now + 11 min → false
it('is false once every started game is final', ...)
it('ignores dropped and voided games', ...)
it('stops watching a game still scheduled 8 hours after its kickoff', ...)
it('liveSyncDue needs a sync older than 30 seconds', ...)      // 29 s → false, 31 s → true, null → true
```

  For `lazySyncBowlPool`: with `claimTtlMs: 25_000` a claim stamped 30 seconds ago is taken and the sync runs; one stamped 20 seconds ago is not; with no `claimTtlMs` a claim stamped 30 seconds ago is still held (today's behavior).

- [ ] **Step 2: Run** → the new tests FAIL.
- [ ] **Step 3: Implement.** In `planSync` the freeze goes in the one place `lockAt` is decided. `lazySyncBowlPool` reads `deps.claimTtlMs ?? CLAIM_TTL_MS` for its cutoff.
- [ ] **Step 4: Run** `npx vitest run src/lib/bowl/__tests__/sync.test.ts` and the file holding the `lazySyncBowlPool` tests → PASS; then `npm run test:run`, `npx tsc --noEmit`, eslint on the changed files.
- [ ] **Step 5: Commit** `Bowl Buster: a passed lock never moves; the sync knows when games are in play`.

---

### Task 3: The board payload and its route

**Files:**
- Create: `frontend/src/lib/bowl/board.ts`, `frontend/src/app/api/bowl/board/route.ts`
- Test: `frontend/src/lib/bowl/__tests__/board.test.ts`, `frontend/src/app/api/bowl/board/__tests__/route.test.ts`

**Interfaces:**
- Consumes: `getPublicPool`, `lazySyncBowlPool`, `errorMessage`, `Admin` (`./server`); `entryState`, `EntryState` (`./entry-rules`); `liveSyncDue`, `asTeam`, `asSeeds`, `BowlGameRow`, `BowlPoolRow` (`./sync`); `refreshBowlPoolInBackground` (`./background-sync`); `SLOTS`, `Slot`, `TeamSnap` (`./bracket`); `ScoreGame`, `ScoreEntry` (`./scoring`); `normalizeSubmitSlug` (`./submit-slug`); `recordingAdmin` in `__tests__/helpers.ts` for fakes.
- Produces:

```ts
export interface BoardGame extends ScoreGame {
  slot: Slot | null
  name: string
  home: TeamSnap | null
  away: TeamSnap | null
  kickoffAt: string | null
  kickoffTbd: boolean
  period: number | null
  clock: string | null
  voidReason: string | null
}
export interface Board {
  poolName: string; slug: string; seasonYear: number; lockAt: string
  syncedAt: string | null                                   // bowl_pools.last_synced_at
  games: BoardGame[]                                        // included rows only; by kickoff, then name; rows with no kickoff last, in SLOTS order
  teams: Record<string, { abbr: string; name: string }>     // every team on a game row, plus the 12 seeds
  entries: ScoreEntry[]                                     // by name; picks only for games in `games`
}
export interface BoardEntryRow { id: string; entry_name: string; tiebreaker: number; picks: Array<{ game_id: string; team_id: string }> }
export function assembleBoard(args: { pool: BowlPoolRow; poolName: string; games: BowlGameRow[]; entries: BoardEntryRow[] }): Board
export type BoardLoad = { state: 'locked'; board: Board } | { state: 'not_locked'; entryState: EntryState }
/** null for an unknown slug. Reads no entry and no pick unless the pool is locked. */
export async function loadBoard(admin: Admin, slug: string, now?: Date): Promise<BoardLoad | null>
```

- Route `GET /api/bowl/board?slug=<slug>`: 200 `{ board }` when locked; 403 `{ error: 'not_locked' }` before the lock; 404 `{ error: 'not_found' }` for a bad or unknown slug; 500 `{ error: 'unavailable' }` on a thrown error (logged with a fixed phrase and `errorMessage(e)`, never the request URL). Every reply carries `Cache-Control: no-store`. `export const dynamic = 'force-dynamic'`.
- `loadBoard` when locked: read the pool's games; if `liveSyncDue`, `await lazySyncBowlPool(admin, pool.id, { claimTtlMs: 25_000 })` and, when it resolves true, read the pool row and the games again; otherwise call `refreshBowlPoolInBackground(pool)`. A sync that fails or is skipped never fails the load: the stored rows are used. Then read the pool's entries with their picks. Read entries and picks without the 1,000-row cap dropping any (one query embedding each entry's picks, or the paging loop `getEntrantByToken` uses); say which in a comment.

- [ ] **Step 1: Write the failing tests** in `board.test.ts`:

```ts
// assembleBoard
it('lists included games in kickoff order with unscheduled playoff rows last', ...)
it('leaves out dropped games and any pick on them', ...)
it('keeps a voided game, flagged, with its reason', ...)
it('carries every team on the board and the 12 seeds in `teams`', ...)          // a seed that lost in round one is still nameable
it('gives each entry exactly id, name, tiebreaker and picks', () => {
  for (const e of board.entries) expect(Object.keys(e).sort()).toEqual(['id', 'name', 'picks', 'tiebreaker'])
})
it('never carries a person: no email, token or entrant id anywhere in the payload', () => {
  const text = JSON.stringify(board)
  for (const needle of [ENTRANT_EMAIL, ENTRANT_NAME, ENTRANT_TOKEN, ENTRANT_ID, 'entrant', 'email', 'token']) expect(text).not.toContain(needle)
})
// loadBoard (fake admin)
it('returns not_locked before the lock and never reads entries or picks', ...)   // assert the fake saw no bowl_entries / bowl_picks read
it('returns null for an unknown slug', ...)
it('includes the entries of a person who was turned off', ...)
it('syncs first when a game is in play and the last sync is over 30 seconds old, then serves the fresh rows', ...)
it('serves the stored rows when that sync fails', ...)
it('does not wait on ESPN when nothing is in play', ...)
```

  and in `route.test.ts`: 200 with `{ board }` and `Cache-Control: no-store`; 403 `not_locked`; 404 for `?slug=` missing, malformed, or unknown; 500 `unavailable` when `loadBoard` throws, with no stack or message in the body.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement `board.ts`** (`assembleBoard` pure; `loadBoard` as described).
- [ ] **Step 4: Implement the route**, following `app/api/bowl/submit/route.ts` for shape and error handling.
- [ ] **Step 5: Run** both test files → PASS; then `npm run test:run`, `npx tsc --noEmit`, eslint on the changed files.
- [ ] **Step 6: Commit** `Bowl Buster: the board payload (public only after the lock) and its route`.

---

### Task 4: Board view logic

**Files:**
- Create: `frontend/src/lib/bowl/board-view.ts`
- Test: `frontend/src/lib/bowl/__tests__/board-view.test.ts`

**Interfaces:**
- Consumes: `Board`, `BoardGame` (`./board`, type-only import); `scorePick`, `standings`, `PickTone`, `Standing`, `ScoreEntry`, `Hypo` (`./scoring`); `gamesInPlay` (`./sync`, which client code already imports through `entry-rules.ts`); `fmtKickoffTime`, `fmtShortDay`, `POOL_TIMEZONE` (`./format`); `firstRoundLabel`, `placeholderSlotLabel` (`./bracket`). No I/O; safe in the browser.
- Produces:

```ts
export const signed: (n: number) => string             // 7 -> '+7', -3 -> '−3' (U+2212), 0 -> '0'
export const plain: (n: number) => string              // -3 -> '−3', 7 -> '7'
export const ordinal: (n: number) => string            // 1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 101st 111th
export function liveGames(games: BoardGame[]): BoardGame[]             // in progress, not voided
export function nextGames(games: BoardGame[], n: number): BoardGame[]  // scheduled, both teams known, not voided, board order
export function gameCounts(games: BoardGame[]): { final: number; live: number; total: number } // voided games are left out of all three
export interface BoardColumn { game: BoardGame; wide: boolean }        // wide: shown only from 561px
/** Focused game alone; else every live game plus the next game as a wide column; else (nothing live) the next game. */
export function boardColumns(games: BoardGame[], focusId: string | null): BoardColumn[]
export function pickSplit(game: BoardGame, entries: ScoreEntry[]): { home: number; away: number }
export interface Chip { abbr: string; tone: PickTone; dead: boolean; text: string }  // text: '+7' | '−3' | '0' | 'out' | 'void' | ''
export function chipFor(game: BoardGame, pick: string | undefined, teams: Board['teams'], eliminated: ReadonlySet<string>): Chip
/** null when nothing is live. Otherwise places gained (up) or lost (down) against finals only. */
export function movement(s: Standing, anyLive: boolean): { dir: 'up' | 'down' | 'same'; places: number } | null
export type FocusLine =
  | { kind: 'dead'; entryId: string; entryName: string; pickAbbr: string }
  | { kind: 'none'; entryId: string; entryName: string }
  | { kind: 'pick'; entryId: string; entryName: string; rank: number; pickAbbr: string; otherAbbr: string; ahead: number; against: number; ifPickBy10: number; ifOtherBy10: number }
/** For the first two of `mine` (in rank order): where the entry stands on this game. [] for a game with a team missing or already final. */
export function focusLines(board: Board, rows: Standing[], game: BoardGame, mine: string[]): FocusLine[]
/** Entry ids whose name contains q, ignoring case and outer spaces. Every id when q is blank. */
export function matchEntries(entries: ScoreEntry[], q: string): Set<string>
export function gameStatusText(game: BoardGame): string   // 'Void' | 'Final' | 'Q3 4:12' | 'Half' | 'Sat 2:30 PM' | 'Time TBD'
export function gameTitle(game: BoardGame): string        // a bowl's name; a playoff row: its name, or its place in the bracket while unscheduled
export function pollDelayMs(games: BoardGame[], now: Date): number     // 30_000 while gamesInPlay (called with each board game as { included: true, voided, status, kickoff_at: kickoffAt }), else 300_000
```

  `ahead` = entries with a better place than this one; `against` = those among them whose pick on this game is not this entry's pick. `ifPickBy10` / `ifOtherBy10` = this entry's place from `standings` with a `Hypo` of 10–0 for that side. `chipFor` with no pick: `abbr` is `'—'`, `text` `''`. `gameStatusText` for a live game uses `period` and `clock` (`Q1`…`Q4`, `OT` from period 5, `Half` when ESPN's clock reads `0:00` at the end of period 2).

- [ ] **Step 1: Write the failing tests.** One `describe` per export. They must include:

```ts
expect(signed(-3)).toBe('−3'); expect(signed(7)).toBe('+7'); expect(signed(0)).toBe('0')
expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th'])
// boardColumns: focused → that game only; two live → both, plus the next game as wide; nothing live → the next game, not wide; nothing left to play → []
// pickSplit: counts only picks that are one of the two teams
// chipFor: win '+7' / lose '−7' / pending '' / dead with result '−14' and dead true / dead before the game 'out' / void 'void' / no pick '—'
// movement: null when nothing is live; up 3 when baseRank 8 and rank 5; down 2; same
// focusLines: 'pick' line with ahead, against and both what-if places checked against standings() called directly with the same Hypo;
//             'dead' for an eliminated playoff pick; 'none' for an entry with no pick on that game; at most two lines; [] for a final game
// matchEntries: ' ke ' matches 'Kelly N.'; blank matches all; a match keeps its true rank (assert on the Standing looked up by id)
// gameStatusText: each of the six wordings; pollDelayMs: 30_000 nine minutes before a kickoff, 300_000 when the next kickoff is tomorrow
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement `board-view.ts`.**
- [ ] **Step 4: Run** → PASS; then `npm run test:run`, `npx tsc --noEmit`, eslint on the changed files.
- [ ] **Step 5: Commit** `Bowl Buster: board view logic (columns, chips, what-ifs, search, wording)`.

---

### Task 5: The leaderboard page

**Files:**
- Create: `frontend/src/components/bowl/board/use-board.ts`, `use-my-entries.ts`, `bowl-board.tsx`, `game-strip.tsx`, `board-table.tsx`, `focus-panel.tsx`, `pick-chip.tsx`
- Modify: `frontend/src/app/bowls/[slug]/page.tsx` (the `state === 'locked'` branch); `frontend/src/components/brand/public-shell.tsx` only if it has no full-width option (addition only)
- Test: `frontend/src/components/bowl/__tests__/bowl-board.test.tsx`, `frontend/src/components/bowl/__tests__/use-board.test.tsx`

**Interfaces:**
- Consumes: `Board`, `loadBoard` (Task 3); everything in `board-view.ts` (Task 4); `standings`, `eliminatedTeams` (Task 1); `PublicShell`, `Stamp` (`components/brand`); the mock for look and behavior.
- Produces:

```ts
// use-board.ts
/** Starts from `initial`, then re-fetches GET /api/bowl/board?slug= on pollDelayMs. One request in flight at a time; none while the tab is hidden; one at once when it becomes visible again. A failed fetch keeps the last board; `stale` turns true after two failures in a row and false on the next success. */
export function useBoard(slug: string, initial: Board): { board: Board; stale: boolean }
// use-my-entries.ts: localStorage key `bowl-mine:<slug>` holding a JSON array of entry ids
export const myEntriesKey: (slug: string) => string
export function useMyEntries(slug: string, known: string[]): { mine: string[]; toggle: (entryId: string) => void } // ids not in `known` are ignored; unreadable storage reads as []
// bowl-board.tsx
export function BowlBoard(props: { initial: Board }): JSX.Element   // 'use client'
```

**What the page does** (the mock is the reference; where they differ, this list wins):
- Under the pool title: `N entries · X of Y games final · Z live now` (`gameCounts`), and, when `stale` or when `syncedAt` is over 2 minutes old while a game is in play, `Scores last updated <time> Central.`
- Tabs: this task ships the `Leaderboard` view alone. Build the tab bar from an array of tabs and render no tab bar while the array has one item; Task 6 adds `The full sheet` to that array. No placeholder tab or stub component.
- A sticky `Find an entry by name` search box with an `n of N` count; filtering keeps each row's true place; `No entry matches that name.` when empty.
- Game strip: a `N live now` button (returns to all live games), then live games, then the next two games. Each card: status line (`Next · ` before an upcoming kickoff), the game's short title, and for each team its abbreviation, a bar and count of entries on it, and its score when there is one. Tapping a card focuses it; tapping it again, or `N live now`, clears the focus. Cards are buttons with `aria-pressed`.
- Focus panel for the focused game: full name; score and status, or the kickoff; `<n> entries have <ABBR>` for each side with `(+7 as it stands)` when there is a margin; then one sentence per `FocusLine` in the mock's wording. No "nudge" buttons.
- The note `Points count live games as if they ended right now. ▲▼ shows places gained or lost since those games kicked off.`
- The table: place with movement, entry name, one chip per column from `boardColumns` (wide columns hidden under 561px), points. With entries marked as yours and no search: a `Your entries` group first, then `Everyone · N entries` with every entry, yours included. Tapping a row marks or unmarks it as yours (the row is a button to assistive tech: `aria-pressed`, keyboard operable); a marked name gets the yellow highlight.
- With no entries: `No entries were in when picks locked.` and no table.
- 375px: no sideways page scroll; a 60-character entry name wraps or truncates inside its cell and the points stay on screen; chips and cards are at least 44px tall to tap.

- [ ] **Step 1: Write the failing tests.**

```tsx
// use-board.test.tsx (fake timers, mocked fetch, document.visibilityState stubbed)
it('fetches again after the poll delay and swaps in the new board', ...)
it('never has two requests in flight', ...)                  // a fetch that has not settled when the timer fires again → fetch called once
it('does not fetch while the tab is hidden and fetches once when it is shown again', ...)
it('keeps the last board when a fetch fails, and reports stale after two failures in a row', ...)
it('stops on unmount', ...)
// bowl-board.test.tsx (a small Board fixture built with assembleBoard: 2 live games, 1 upcoming, 1 final, 25 entries, two of them level on points)
it('ranks entries and shows total points with a real minus sign', ...)
it('gives tied entries the same place and skips the next', ...)
it('shows a chip per live game: green +margin when ahead, pink −margin when behind, crossed out "out" for an eliminated playoff pick', ...)
it('shows movement only while a game is live', ...)
it('focuses a game when its card is tapped and returns with "live now"', ...)
it('filters by search and keeps each true place; says so when nothing matches', ...)
it('marks an entry as yours on tap, pins it under "Your entries", keeps it in the list, and remembers it in bowl-mine:<slug>', ...)
it('ignores a remembered id that is not on the board', ...)
it('says scores were last updated when the data is stale', ...)
it('renders a 60-character entry name without losing the points cell', ...)   // the points cell is in the document and the name cell has a truncating/wrapping class
it('says nobody entered when there are no entries', ...)
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Build the hooks and components.** `bowl-board.tsx` computes `standings(board.games, board.entries)` and `eliminatedTeams(board.games)` once per board with `useMemo` and passes rows down; children take plain props and hold no data logic.
- [ ] **Step 4: Wire the page.** In `app/bowls/[slug]/page.tsx`, when `state === 'locked'` call `loadBoard(admin, slug)`; on `{ state: 'locked', board }` render `<BowlBoard initial={board} />` in `PublicShell` at full width (`aside={<Stamp>Locked</Stamp>}`); otherwise fall through to today's notices. The `open` and `not_open` branches are untouched.
- [ ] **Step 5: Run** the two test files → PASS; then `npm run test:run`, `npx tsc --noEmit`, eslint on the changed files.
- [ ] **Step 6: Commit** `Bowl Buster: the leaderboard goes up at the lock (game strip, focus, search, your entries, live refresh)`.

---

### Task 6: The full sheet

**Files:**
- Create: `frontend/src/components/bowl/board/full-sheet.tsx`
- Modify: `frontend/src/components/bowl/board/bowl-board.tsx` (add the second tab)
- Test: `frontend/src/components/bowl/__tests__/full-sheet.test.tsx`

**Interfaces:**
- Consumes: `Board`, `Standing`, `scorePick`, `chipFor`, `gameStatusText`, `gameTitle`, `ordinal`, `plain`, `signed`, `matchEntries`; `mine` / `toggle` from `useMyEntries`; the search text held by `BowlBoard`.
- Produces: `export function FullSheet(props: { board: Board; rows: Standing[]; eliminated: ReadonlySet<string>; mine: string[]; onToggleMine: (entryId: string) => void; query: string }): JSX.Element`

**What it does:** a real `<table>` in its own scrolling box. Entries are rows in rank order; games are columns in board order; the last column is `Tiebreaker`. The header row and the entry column stay in place while scrolling. Each column header: round tag for a playoff game (`Round 1`, `Quarter`, `Semi`, `Final`), both teams with scores when there are any (the winner bold), then the status (`Final`, live period, the date, or `Void`); its `title` is the game's full name. Each cell: the picked team's abbreviation and its points, green / pink / crossed out as on the leaderboard; `—` for no pick; `void` for a voided game. Under 561px the entry column is slim, with place and points under the name. The same search and "your entries" grouping as the leaderboard. On first show the box scrolls so the first live game's column sits beside the entry column; with nothing live, the first game that is not final; a re-render from a poll keeps the reader's scroll position. Above it: `Every entry, every pick. Scroll right for later games. Crossed-out playoff picks are teams already eliminated.`

- [ ] **Step 1: Write the failing tests.**

```tsx
it('has one row per entry in rank order and one column per game plus Tiebreaker', ...)
it('shows each pick with its points and a real minus sign', ...)
it('crosses out an eliminated playoff pick and shows the margin it lost once that game has a score', ...)
it('shows — for a missing pick and void for a voided game', ...)
it('marks the winner in a final game column header', ...)
it('groups "Your entries" above "Everyone" and repeats them in the list', ...)
it('filters by the search text', ...)
it('scrolls to the first live game on first show and keeps the scroll position on a new board', ...) // scrollLeft set once; a rerender with a new board leaves a changed scrollLeft alone
it('switches from the Leaderboard tab to The full sheet and back, keeping search and marked entries', ...) // through BowlBoard
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement `full-sheet.tsx` and add the tab** in `bowl-board.tsx` (`role="tab"`, `aria-selected`, arrow keys move between tabs).
- [ ] **Step 4: Run** → PASS; then `npm run test:run`, `npx tsc --noEmit`, eslint on the changed files.
- [ ] **Step 5: Commit** `Bowl Buster: the full sheet (every entry, every pick)`.

---

### Task 7: After the lock everywhere else, and the notes

**Files:**
- Modify: `frontend/src/app/bowls/[slug]/e/[token]/page.tsx`, `frontend/src/components/bowl/my-entries.tsx`, `frontend/src/lib/bowl/board.ts` (`entryStandings`), `frontend/src/app/bowls/[slug]/page.tsx` (`generateMetadata`), `frontend/src/app/bowls/[slug]/opengraph-image.tsx`, `frontend/src/components/bowl/bowl-settings-card.tsx`, `CLAUDE.md`, `docs/superpowers/specs/2026-12-04-bowl-buster-design.md`
- Create: `frontend/src/components/bowl/board/mark-mine.tsx`
- Test: `frontend/src/components/bowl/__tests__/my-entries.test.tsx`, `frontend/src/lib/bowl/__tests__/board.test.ts`, `frontend/src/components/bowl/__tests__/commissioner-cards.test.tsx`

**Interfaces:**
- Consumes: `loadBoard` (Task 3), `standings` (Task 1), `ordinal`, `plain` (Task 4), `myEntriesKey` (Task 5).
- Produces:
  - In `board.ts`: `export interface EntryStanding { rank: number; total: number; of: number }` and `export function entryStandings(board: Board, entryIds: string[]): Record<string, EntryStanding>` (pure; `of` is the number of entries on the board; an id not on the board is left out). `lib/bowl/server.ts` and `EntrantView` do not change (`board.ts` imports from `server.ts`, so the reverse import is not added): the private page itself calls `loadBoard` when `view.state === 'locked'` and passes `entryStandings(board, view.entries.map(e => e.id))` to `MyEntries` as a new optional prop `standings?: Record<string, EntryStanding>`.
  - `export function MarkMine(props: { slug: string; entryIds: string[] }): null` (`'use client'`): on mount adds `entryIds` to `bowl-mine:<slug>` without removing ids already there; unreadable or unwritable storage is ignored.

**What changes:**
- **Private link after the lock:** the page calls `loadBoard` only when the pool is locked (before the lock it reads nothing about anyone else, as today). Each entry card shows `3rd of 116 · 42 points` (or `−18 points`); the top section says `Picks are locked.` with a button `See the leaderboard` to `/bowls/<slug>`; `MarkMine` is rendered with that person's entry ids. No edit, re-pick or add-entry control (already the case). Before the lock the page is exactly as it is today.
- **Link preview after the lock:** description `The leaderboard is up: every entry and every pick, scored live.`; the image's line reads as a leaderboard (pool name, `Leaderboard`, the entry count) instead of an invitation. Before the lock both are unchanged. Nothing from a token goes into either.
- **Commissioner settings card after the lock:** the public link's heading reads `Leaderboard link`; before the lock it is unchanged.
- **Notes:** in `CLAUDE.md` replace the "Bowl Buster Scoring (not built yet)" section with how scoring works and where it lives; add key-file rows for `scoring.ts`, `board.ts`, `board-view.ts`, `components/bowl/board/`, `app/api/bowl/board/route.ts`; add notes for: the lock never moving once passed; `loadBoard` being the only reader of other entries' picks; what the board payload may hold; the refresh rule (30 s in play, 5 min otherwise, one ESPN call per 30 s); plans 1–3 done, plan 4 left. In the spec, add a short "§11 What plan 3 decided" listing the ten calls at the top of this plan.

- [ ] **Step 1: Write the failing tests.**

```tsx
// board.test.ts
it('entryStandings gives each asked-for entry its place, points and the field size', ...)   // equals standings() over the same board
it('entryStandings leaves out an id that is not on the board', ...)
// my-entries.test.tsx
it('shows place, field size and points on each entry after the lock, with a real minus sign', ...)
it('links to the leaderboard after the lock and shows no edit or add control', ...)
it('MarkMine adds the ids to bowl-mine:<slug> and keeps ids already there', ...)
it('MarkMine does nothing when storage throws', ...)
// commissioner-cards.test.tsx
it('calls the public link the leaderboard link once picks are locked', ...)
```

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the changes above.
- [ ] **Step 4: Run** the three test files → PASS; then `npm run test:run`, `npx tsc --noEmit`, eslint on the changed files.
- [ ] **Step 5: Update `CLAUDE.md` and the spec.**
- [ ] **Step 6: Commit** `Bowl Buster: the private link, link preview and commissioner card after the lock; notes`.

---

### Task 8 (Controller): check it for real

Done by the controller, not a subagent.

- [ ] **Step 1:** `npm run test:run`, `npx tsc --noEmit`, `npm run build` from `frontend/`: all clean. The Desperation diff against `main` prints nothing.
- [ ] **Step 2 (Controller, SQL on the demo pool only):** on `Bowl Buster Replay 2025` (slug `bowl-buster-replay`, 116 made-up entries, 2025 games), note its `lock_at`, then set `lock_at` to a past time so the board goes up. Confirm its games hold 2025 final scores (press Sync as the commissioner if not).
- [ ] **Step 3:** in the browser at 375px and at desktop width: the leaderboard, a focused game, search, marking entries as yours, the full sheet, the private link of one demo person. No console errors, no sideways page scroll at 375px. Compare three entries' totals with a hand sum from the full sheet's cells.
- [ ] **Step 4 (Controller, SQL on the demo pool only):** to see a live game, set one final game on the replay pool to `in_progress` with a mid-game score, and stamp the pool's `sync_claimed_at` and `last_synced_at` far enough ahead that no sync overwrites it during the check. Check the strip, chips, movement arrows, the focus panel's sentences and that the page asks for new data every 30 seconds. Then put the row and both stamps back, and press Sync.
- [ ] **Step 5:** the board route answers 403 for `bowl-buster-test` (not locked) and 200 for the replay pool; the 200 body has no email, name or token of a demo person.
- [ ] **Step 6:** the Desperation check from plan 2: logged in as the super admin, the live Desperation pool's dashboard page, public page and standings render as before with no console or server errors.
- [ ] **Step 7:** restore the replay pool's `lock_at` only if Brandon wants it un-locked; otherwise leave the board up as the demo. Report what was changed on that pool.
