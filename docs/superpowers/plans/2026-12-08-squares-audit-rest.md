# Squares: the rest of the December audit — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the squares audit findings still open after the bowl-season merge (6, 7, 8, 10, 11, 13, 15 and the new C), so NFL playoff and Super Bowl squares can run without a commissioner babysitting a browser tab, and Drew's College Football pool shows its championship halftime winner correctly.

**Architecture:** Reuse what the College Football work proved: a server-side ESPN refresh driven by page views (one claim per pool per minute), ESPN's teams in ESPN's order, and status mapping that never moves a live game back to scheduled. Extend it to NFL playoffs and March Madness pools, harden the old commissioner sync route, and tidy the public page, create/delete and dead code. Every database change goes into a migration file that is NOT applied: the controller applies it later with Brandon's yes and a snapshot.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind v4 (named tokens only), Supabase (service-role client on the server), Vitest + Testing Library.

**Spec:** `docs/audits/squares-audit-2026-12-05.md` (findings and "What this changes for the fixes"; Brandon approved all of its suggestions on 2026-12-05) and `.superpowers/squares-open-findings-2026-12-08.md` (re-check of today's code with file:line evidence; read the section for your finding before you start).

## Global Constraints

- Desperation is live and must not break: no file under `frontend/src/lib/desperation/`, `components/desperation/`, `app/desperation/`, `app/api/desperation/`, `lib/data/desperation.ts` is edited. Importing from them (e.g. `mapEspnStatus` in `lib/desperation/schedule.ts`) is fine. `git diff main --stat -- <those paths>` prints nothing before every commit.
- Shared files that other pool types use (`components/pools/create-pool-button.tsx`, `components/pools/delete-pool-button.tsx`, `components/orgs/delete-org-button.tsx`) change only in ways that keep every other pool type's behaviour on success identical; their tests must keep passing unchanged.
- No database change is applied by anyone but the controller. A task that needs one writes it to `docs/migrations/2026-12-08-squares-<name>.sql` with a header `-- NOT YET APPLIED`, a rollback section, and code that works both before and after it is applied.
- No new dependency. No new email. Named design tokens only (`ink`, `ink-muted`, `paper`, `paper-shade`, `desk`, `rule`, `rule-strong`, `ledger`, `ledger-tint`, `stamp`, `hl-*`), never Tailwind palette names; text on `bg-stamp`/`bg-ledger` is `text-paper`.
- Commissioner screens work at 375px: no sideways scrolling, tap targets at least 44px.
- ESPN calls: 8-second timeout (`AbortSignal.timeout(8_000)`), `cache: 'no-store'`, and one ESPN call per pool per minute at most from page views (reuse the claim on `sq_pools.scores_synced_at`).
- A live game never moves back to `scheduled`; between-quarter, delayed and halftime statuses are `in_progress` (reuse `mapEspnStatus` from `lib/desperation/schedule.ts` as the college path does).
- A period's score (Q1, halftime, Q3) is recorded only once the game is past that period: as `lib/squares/espn-postseason.ts:159-163` does.
- Winners are written only through `lib/squares/winners.ts` / the `replace_sq_game_winners` RPC, never raw inserts.
- Times shown to people are Central.
- Do not touch Bowl Buster code (`lib/bowl`, `components/bowl`, `app/bowls`, `app/api/bowl`).

## Review Focus

1. A game linked to ESPN whose typed teams are the reverse of ESPN's: after linking, the names on screen and the scores under them must match ESPN, and the winning square must be the one a viewer would expect from the names.
2. A viewer's phone that slept through a score change and wakes up: the public page must show the new score and winner within a few seconds, for every pool type, without a manual reload.
3. Two people loading the same NFL playoffs pool page during a game: ESPN is asked once per minute for that pool, not once per viewer, and nothing is written twice.
4. The second quarter of a game that pays halftime: no halftime winner appears until the half is over.
5. Creating a squares pool when the second or third insert fails: no half-made pool is left behind, and other pool types create exactly as before.

---

### Task 1: The College Football championship's halftime winner is not drawn as the champion (finding 10)

**Files:** `lib/squares/winner-calculation.ts`, `components/squares/square-cell.tsx`, `components/squares/squares-grid.tsx` (legend), `lib/squares/round-config.ts` if it lists rounds, tests in `lib/squares/__tests__/winner-calculation.test.ts`, `components/squares/__tests__/square-cell.test.tsx`.

- Add a display round `cfp_final_halftime` exactly as `super_bowl_halftime` works: rank between `cfp_sf` and `cfp_final` in `ROUND_HIERARCHY`; `winningRoundFor('cfp_final', 'halftime' | 'halftime_reverse')` returns it; a non-circled mark (the pink `hl-pink` fill the Super Bowl half uses is fine; it must not be `final: true`); legend line `Championship half` shown only where the championship pays halftime (follow how the Super Bowl half legend is gated).
- Replace the test that locks the old behaviour (`winner-calculation.test.ts:581`) and add: a halftime win on the championship maps to `cfp_final_halftime`; the final winner still outranks it on the same square; a square that won the half and nothing else is not circled.

### Task 2: The public page catches up after a phone sleeps or the connection drops (finding 11)

**Files:** new `hooks/use-page-freshness.ts` (or similar), `components/squares/public-realtime-grid.tsx`, `components/squares/public-realtime-games.tsx`, `hooks/use-score-refresh.ts`; tests for the hook.

- One hook, used by the public squares page for every pool type: `router.refresh()` when the tab becomes visible after being hidden for 15 seconds or more, when the browser comes back `online`, and when a realtime channel reports `SUBSCRIBED` after having been subscribed before (a rejoin). At most one refresh per 5 seconds.
- `useScoreRefresh`: on tab return, refresh the page whatever the POST's result (today it only reloads if that request changed something).
- Tests with fake timers and dispatched `visibilitychange` / `online` events: refresh fires after a long hide, not after a 2-second hide, once for a burst, and on a rejoin but not on the first subscribe.

### Task 3: The commissioner sync route is safe and correct (findings 7 and 8, code part; the Q2 halftime bug)

**Files:** `app/api/squares/sync-score/route.ts`, `lib/squares/live-sync.ts`, `components/squares/live-scoring-control.tsx` (request body), tests in `app/api/squares/sync-score/__tests__/route.test.ts`, `lib/squares/__tests__/live-sync.test.ts`.

- Auth: the route takes `sqGameId` (not a bare ESPN id) and calls `requireSquaresCommissioner` (`lib/squares/server-auth.ts`) for that game's pool; 401 signed out, 403 not a commissioner, 404 unknown game. The ESPN id comes from the game row.
- Lookup by id: ESPN's per-event summary endpoint for the game's sport (`site.api.espn.com/apis/site/v2/sports/<football/nfl | basketball/mens-college-basketball | football/college-football>/summary?event=<id>`), so a game from an earlier playoff week is found. Map the summary's header competition the same way the scoreboard event is mapped today; if the summary shape needs it, share one mapper.
- 8-second timeout; status through `mapEspnStatus`; never write `scheduled` over `in_progress` (guard in `applyEspnScore`).
- Period scores only once the game is past the period (see Global Constraints). Add the missing test: a Q2-in-progress reply run through `applyEspnScore` records no halftime score and no halftime winner; `STATUS_HALFTIME` or period 3 does.
- Fix the file header's `@auth` line to say what the route now does.

### Task 4: NFL playoffs and March Madness pools refresh from ESPN on their own (finding 7)

**Files:** `lib/squares/refresh-scores.ts`, `app/api/squares/refresh-scores/route.ts`, `app/view/[slug]/page.tsx`, `components/squares/playoff-content.tsx`, `components/squares/live-scoring-control.tsx`, a new or extended ESPN-by-id fetcher shared with Task 3, tests in `lib/squares/__tests__/refresh-scores.test.ts`.

- Ruling (controller): the page-view refresh that College Football pools use is extended to `nfl_playoffs` and `march_madness` pools. It refreshes only included games that have an `espn_game_id`, are not final, and are live or due within 5 minutes (same `needsEspnRefresh` idea), fetching each such game by id (Task 3's fetcher). Same claim, same throttle, same winner writes through `replace_sq_game_winners` with the pool's locked numbers, same "never back to scheduled" and period rules. A pool whose numbers are not locked records no winners (as today).
- The public page and the commissioner page start it exactly as they do for college pools (server render + `useScoreRefresh`).
- `LiveScoringControl`: "Start Live" polling goes away; the control keeps a `Sync now` button (calls the Task 3 route once) and shows `Updates on its own during the game` for a linked game. An unlinked game shows how to link it (Task 5).
- Single-game pools (Super Bowl) stay hand-entered: no change in this task.
- Tests: an NFL pool with one live linked game refreshes that game and records its winners; an unlinked game is skipped; a second call inside the minute is throttled; a single-game pool is skipped.

### Task 5: A game linked to ESPN takes ESPN's teams in ESPN's order (finding 6)

**Files:** `components/squares/edit-game-teams-button.tsx`, the route or server action that saves it (create one under `app/api/squares/` if the save is a browser write today, authorized with `requireSquaresCommissioner`), `lib/squares/refresh-scores.ts` / `lib/squares/bowl-season.ts` (refresh rule), tests.

- When a commissioner saves an ESPN game id, the server looks the game up (Task 3's fetcher) and writes ESPN's home and away team names onto the row in ESPN's order; the dialog shows the teams it will use before saving (`ESPN lists: <away> at <home>`). An id ESPN does not know is refused with a message; nothing is saved.
- Before kickoff, every refresh resets a linked game's names to ESPN's order (the college rule, now for NFL and March Madness too). After kickoff names are kept; if ESPN's pair is the row's pair in the other order, the refresh writes ESPN's names in ESPN's order rather than putting scores under the wrong names.
- The ESPN id field is hidden for single-game pools and for College Football games (their id comes from the load and must not be changed by hand).
- Tests: a reversed typed pair becomes ESPN's order on link; a reversed pair after kickoff is corrected before scores are written; a single-game dialog has no ESPN field.

### Task 6: Creating or deleting a pool leaves nothing half-made (finding 13)

**Files:** `components/pools/create-pool-button.tsx`, `components/pools/delete-pool-button.tsx`, `components/orgs/delete-org-button.tsx`, their tests.

- Ruling (controller): code-only, no database function. Create: if any insert after the `pools` row fails, delete what this submit already inserted (games, type row, then the `pools` row), then show the error; the success path is unchanged for every pool type. Delete: check every `error` and stop at the first failure with a message naming what failed; a delete that RLS silently skips (zero rows where one was expected, use `.select('id')`) is reported as a failure, not success.
- Tests: squares create with a failing `sq_pools` insert removes the `pools` row; a failing games insert removes both; a squares delete whose `sq_games` delete errors stops and reports; the existing tests for every other pool type pass unchanged.

### Task 7: Dead code and colours (finding 15)

**Files:** as listed in `.superpowers/squares-open-findings-2026-12-08.md` §15.

- Delete: `components/squares/score-change-log.tsx`, `components/squares/payout-leaderboard.tsx`, `loadingCell` in `squares-grid.tsx`, `squaresForGrid` and the `user_id`/profiles reads only it needs in `lib/data/squares.ts`, the `score_change_final_both` win-type branches (keep the display round of that name), the legacy `user_id` branch in `components/members/member-actions.tsx`, and the unused types in `lib/squares/types.ts` / their re-exports. Confirm each is unused with a grep before deleting.
- Replace every raw palette class in `components/squares/**` with named tokens (mapping suggestions in the findings file), and `text-white` on `bg-stamp` with `text-paper`. The quarter-marker badges keep four distinguishable colours (`hl-blue`, `hl-green`, `hl-orange`, `hl-violet` with `text-ink`).
- No behaviour change; existing tests pass; a grep for palette names in `components/squares` prints nothing.

### Task 8: Public reads ready for tighter database permissions, and the migration written (finding 8 database part, new C)

**Files:** `app/view/[slug]/page.tsx`, `app/view/[slug]/opengraph-image.tsx`, `components/squares/public-realtime-grid.tsx`, `components/squares/public-realtime-games.tsx`, new `docs/migrations/2026-12-08-squares-public-access.sql`.

- Replace the public page's and the image's `select('*')` on `sq_games`, `sq_winners`, `sq_score_changes` with the explicit columns they use (the findings file's column table).
- Realtime: the `sq_winners` and `sq_score_changes` subscriptions are filtered server-side to this pool's games (`sq_game_id=in.(...)`, at most 100 ids; a pool with more falls back to today's unfiltered channel with client-side filtering).
- Migration file, NOT applied: revoke anon SELECT on `sq_squares` and re-grant only `id, sq_pool_id, row_index, col_index, participant_name`; revoke anon INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, REFERENCES on all five `sq_*` tables; drop the legacy member policies `Approved members can claim squares` (sq_squares INSERT) and `Members can unclaim own squares` (sq_squares DELETE); add to `replace_sq_game_winners` a check that every supplied `square_id` belongs to the game's pool (raise otherwise), keeping its signature and SECURITY INVOKER. Header lists what to check after applying (public page loads, a square claimed by the commissioner appears live on the public page, winners appear live).
- Tests: the page's queries name their columns (a test that fails on `select('*')` for these three tables is enough).
