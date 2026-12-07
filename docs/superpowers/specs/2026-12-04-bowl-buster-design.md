# Bowl Buster (2026 rebuild) — Design

Status: draft for approval · 2026-12-04 · Owner: Brandon · Pool manager: Drew

Clickable mocks (the agreed look and behavior; treat as the visual spec):

- Leaderboard + full sheet: `.superpowers/mocks/bowl-buster-leaderboard-mock.html`
- Entry sheet + bracket + submit: `.superpowers/mocks/bowl-buster-entry-sheet-mock.html`

## 1. Intent

A friend-group bowl pool that has run for years on a Google Form plus an Excel sheet moves into BN
Pools. Everyone picks the winner of every bowl and fills out the whole College Football Playoff
bracket before the first kickoff; scoring is margin of victory. The fun of the Excel sheet was
following along live: seeing everyone's picks and knowing who ahead of you has the other side of the
game that's on. The rebuild keeps that, removes the hand work (form export, score entry), and
replaces last year's Bowl Buster implementation, which was built but never used and was fragile.

**Why now:** matchups are announced Sunday 2026-12-06; the first bowl ESPN lists kicks off Saturday
2026-12-12 at 11:00 AM Central.

## 2. Goals, non-goals, anti-goals

**Goals**

- One link, no account: fill out the full sheet (name, email, entry name, every game, the bracket,
  a tiebreaker) and submit.
- Multiple entries per person, grouped under their email.
- Games, matchups, kickoff times, betting lines, scores, and playoff advancement come from ESPN with
  no manual entry in the normal case.
- After the lock, one public page shows every entry and every pick, with a live leaderboard built
  around the games that are on right now. Works on a phone; uses the full width on a desktop.
- Handles a team being swapped out of a bowl and a bowl being cancelled.
- Scoring is correct by construction and covered by tests that replay a real season.

**Non-goals (this season)**

- Money, payments, or paid/unpaid tracking. Drew collects outside the app.
- Player accounts or passwords.
- Against-the-spread scoring. The line is display only.
- A generic pick'em engine shared with other pool types.
- Email reminders, recap emails, push notifications.
- A 16-team or other playoff format. The bracket is the 12-team format ESPN lists for 2026–27
  (4 first-round games, 4 quarterfinals, 2 semifinals, final).

**Anti-goals (would make it a failure even if it works)**

- Anyone can see another entry's picks before the lock.
- A wrong score: playoff picks left out of totals, a stale total, two people seeing different
  standings.
- Any risk to the live NFL Desperation pool or to March Madness data (`bb_teams`, `mm_*`).
- Commissioner setup that needs more than a few taps. Last year's playoff setup took about 16 saves.

## 3. Rules (decided with Brandon)

1. **A pick** is the winner of a game. Every included game, bowl or playoff, is one pick.
2. **Scoring per game,** once it has a result: margin = |score difference|. Picked the winner:
   +margin. Otherwise: −margin.
3. **Playoff bracket** is filled out completely up front (4 first-round, 4 quarterfinal, 2 semifinal,
   1 final = 11 picks). For a later-round game, if the entry's team is playing it scores like any
   game. If the entry's team is already eliminated, the entry loses **that game's** margin no matter
   who wins. (Rule 2 already produces this: the pick is not the winner.)
4. **Entries are complete or not submitted.** Every included game and the tiebreaker must be filled in.
5. **Tiebreaker:** total points by both teams in the national championship. At the end, every tie on
   points, at any place, is ordered by closest to the actual total (absolute difference); entries
   still tied share the place. *(Applying it to every place, not only first, is the designer's
   call.)*
6. **Lock:** all entries lock at the kickoff of the first included game. Before the lock nobody can
   see any other entry's picks. After the lock everything is public.
7. **Editing:** a pool setting, default off. Off: a submitted entry is final. On: an entrant can edit
   their entries until the lock.
8. **Team swapped before the lock:** picks on the team that left are cleared; that game reopens for
   re-pick for everyone (even with editing off); affected entrants are emailed; the commissioner sees
   who has not re-picked. Picks on the team that stayed are kept. Not re-picked by the lock = that
   game scores 0 for that entry.
   *Designer's call, generalizing this:* there is one mechanism, "this entry has no valid pick for
   an included game." It covers a swap, and also a game that gets included (or gets its teams) after
   entries already exist. Such entries are flagged, their entrants emailed, and they can pick just
   that game until the lock; unpicked at the lock scores 0 for that game.
9. **Team swapped after the lock:** the game is voided (0 for everyone).
10. **Game cancelled:** before the lock it comes off the sheet; after the lock it is voided
    (0 for everyone).
11. **Dropping games:** the commissioner can exclude any game before the lock (e.g. a bowl the group
    doesn't count). Excluded games are not on the sheet and never score.
12. **Live scoring:** leaderboard totals count in-progress games as if they ended now. The movement
    arrow compares rank now with rank on finals only.
13. Bowl games cannot end tied; if a feed ever shows a final tie, that game scores 0.
14. **Opening entries** *(designer's call)*: the commissioner opens entries explicitly. Opening
    requires that every included game has both teams known and that the twelve playoff seeds are
    confirmed. A game with a side still TBD must be excluded or waited for; it is never shown as a
    half-known pick. Once the first entry exists, seeds can no longer be changed from the
    commissioner page (a wrong seed after that point is a manual repair by Brandon, not a feature).

## 4. Constraints

- Stack and conventions as the repo stands: Next.js 16 App Router, TypeScript, Tailwind v4, Supabase.
  Push to `main` deploys to Vercel production. No Vercel cron is configured.
- Visual system is `DESIGN.md` ("The Break-Room Sheet"): named tokens only, `components/brand/*`,
  no nested cards, 12px text floor, 44px touch targets on phones.
- Players have no auth user. As with NFL Desperation, an access token in a URL is the credential and
  visibility is enforced in server code, not RLS.
- `bb_teams` is shared with March Madness and must not be altered or dropped.
- The old `bb_*` tables (all empty in production as of 2026-12-04 except `bb_teams`, plus one
  template row set) are not reused.
- `pools_type_check` already allows `bowl_buster`; `lib/site-settings.ts` `PoolTypes` does not list it.
- Schema changes are applied through the Supabase MCP (it failed to connect in the design session;
  reconnect before starting). All-new tables may go straight to production, as Desperation's did;
  nothing existing is altered in phase 1–3.
- ESPN's unofficial scoreboard API is the only data source. Verified 2026-12-04:
  `…/college-football/scoreboard?seasontype=3&dates=<seasonYear>&groups=80&limit=200` returns the
  whole postseason (48 events for 2026, teams `TBD` until selection; 46 for 2025 with finals and
  playoff seeds in `curatedRank`). Date-range queries fail with HTTP 400. Lines (`odds[0].details`,
  e.g. `MIA -3`, DraftKings) are present on scheduled games and disappear once a game starts.

## 5. Approaches considered

| | Approach | Trade-off | Outcome |
|---|---|---|---|
| A | **Fresh tables, Desperation-style.** One game list (bowl and playoff rows alike), one pick shape, server-only writes and reads, totals computed from picks + results on read. | New schema to write; old tables left to clean up. | **Chosen.** Removes the bowl/playoff split that caused last year's unscored bracket, and every fragile path found in the audit. |
| B | Repair the old `bb_*` tables and code. | No migration, but seven playoff tables, two sources of truth for round-one teams, a one-shot advance trigger, browser-side writes, RLS-only locking with gaps. | Rejected: more work than replacing, and the tables are empty. |
| C | Extend NFL Desperation's `nd_*` tables. | Shares sync code, but those tables are week-shaped and that pool is live mid-season. | Rejected: risk to a live pool. Reuse its patterns only. |

Brandon delegated the build approach ("if we need to start the tables from scratch, we can"); A is
the designer's call.

## 6. Design

### 6.1 Shape of the data (designer's call; builder may refine names and columns)

New table prefix `bowl_` (avoids confusion with the legacy `bb_` set).

- **`bowl_pools`** — 1:1 with `pools`. `public_slug`, `season_year`, `lock_at` (kept equal to the
  earliest included kickoff by the sync; commissioner may override), `allow_edits`, `entries_open`,
  `playoff_seeds` (seed 1–12 → team), `max_entries_per_email` (default 10).
- **`bowl_games`** — one row per game **per pool** (pool-scoped so per-pool drop/void state lives on
  the row and deleting a pool cascades; last year's shared-games-plus-junction design orphaned rows).
  ESPN event id, name, kickoff, home/away team snapshot (ESPN team id, abbreviation, short name,
  rank/seed, logo), scores, status (`scheduled | in_progress | final`), period/clock, line
  (`odds_details`, provider; keep the last known line when ESPN omits it), `round`
  (`bowl | r1 | qf | sf | final`), `bracket_slot` (`R1A…F`, null for bowls), `included`, `voided` +
  reason, `reopened_at`, `pending_change` (see 6.4), `last_synced_at`. Unique (pool, ESPN event id).
  All 11 playoff rows exist from setup even while teams are unknown.
- **`bowl_entrants`** — one per email per pool: name, email (unique per pool, case-insensitive),
  `access_token`, disabled flag.
- **`bowl_entries`** — entrant, entry name (unique per pool, case-insensitive), tiebreaker,
  submitted/updated timestamps.
- **`bowl_picks`** — (entry, game) → picked team (ESPN team id). Primary key (entry, game).

No anon or member RLS access on any `bowl_*` table. Everything goes through server code using the
service-role client (`lib/supabase/admin.ts`), which does its own authorization, exactly as
`lib/desperation/server.ts` does. No totals are stored.

Teams are snapshotted on game rows from ESPN rather than linked to `bb_teams`.

### 6.2 The bracket

The bracket is a fixed 12-team template in code, not tables:

```
R1A: 8 v 9   → QFA vs seed 1        SFA: QFA winner v QFD winner
R1B: 7 v 10  → QFB vs seed 2        SFB: QFB winner v QFC winner
R1C: 6 v 11  → QFC vs seed 3        F:   SFA winner v SFB winner
R1D: 5 v 12  → QFD vs seed 4
```

- `playoff_seeds` on the pool is the only bracket input the entry sheet needs: round-one pairs and
  byes follow from seeds 1–12. It is filled from ESPN at setup (playoff teams' `curatedRank` matched
  the official seeds in 2025) and shown to the commissioner to confirm or correct.
- Each ESPN playoff event is attached to its slot by matching teams: a first-round event by its two
  seeds; a quarterfinal by its bye seed or, failing that, by a round-one winner; a semifinal by
  either participant's lineage; the final is unique. The commissioner can assign an event to a slot
  by hand if matching can't decide yet (which bowl hosts which quarterfinal is public on selection
  day).
- A playoff pick is a team for a slot. Validity is checked on the server at submit: each later-round
  pick must be one of the two teams the entry's own earlier picks send there.
- Advancement needs no trigger: the sync writes whatever teams ESPN reports into each game row, and
  scoring reads results. Correcting a score simply changes the next read.

### 6.3 ESPN sync

Modeled on `syncScheduleWeek` / `syncScoresWeek` in `lib/desperation/server.ts`.

- **Setup sync** (commissioner action, repeatable): fetch the postseason, upsert `bowl_games` for the
  pool, classify playoff rounds from the event headline, fill `playoff_seeds`, recompute `lock_at`.
- **Refresh sync:** updates teams (TBD → known), kickoff times, lines, scores, status, clock. Runs
  lazily, throttled (Desperation uses 20s), when the public page or board endpoint is hit while any
  included game is live or past its kickoff; and on a slower cadence before the lock so matchups,
  times and lines stay current while entries are open.
- Reads after a sync must not be served from Next.js request memoization (the cause of
  Desperation's stuck-week bug; the admin client's `liveFetch` already handles this).
- An ESPN failure or timeout never blocks a page render; the page shows the last synced data.

### 6.4 Swaps and cancellations

The sync never applies a destructive change by itself. When a game that already had a known team
shows a different team, or ESPN reports it cancelled/postponed out of the window, the sync records
`pending_change` on the row and leaves picks alone. The commissioner sees it flagged and confirms
with one action, which applies rule 8, 9 or 10 depending on whether the pool has locked. The
commissioner can also trigger a swap or void by hand. TBD → known team is normal filling and applies
automatically.

### 6.5 Entry flow (public, no account)

Routes are the builder's to name; suggested `/bowls/[slug]` (public page) and
`/bowls/[slug]/e/[token]` (my entries), mirroring `/desperation/[slug]`.

- **Before the lock, `/bowls/[slug]`** shows the entry sheet per the mock: who it's for, scoring
  rules, bowls in kickoff order with the line under each game when known, the bracket (stacked
  rounds on phones, four columns from ~900px), champion call-out, tiebreaker, sticky progress bar
  with "next unpicked" → "Submit entry". A draft is kept in the browser only (localStorage) until
  submit. The page also shows how many entries are in, nothing else about them.
- **Submit** is one server call that validates everything (all included games picked, bracket
  consistent, tiebreaker present, email shape, entry-name uniqueness, per-email cap, pool open and
  not locked) and writes entrant + entry + picks atomically. It emails a confirmation containing the
  picks and the private link (Resend, as Desperation). A basic abuse guard is required on this
  public write (honeypot and/or rate limit; builder's choice).
- **The private link is delivered by email only,** never shown on screen: showing it would hand an
  entrant's link to anyone who types their email. Expect 80–150 entries, most in the first few days,
  and the Resend plan's daily cap is unknown, so a failed or capped send must not be silent
  *(designer's call)*: the entry is still saved, the submitter is told plainly that the email did
  not go out, and the commissioner page lists entrants whose confirmation is unsent with a resend
  action.
- **The entry form loads an existing entry** from the start, because the single-game re-pick
  (rules 8 and 14) needs it. Edit-until-lock (rule 7) is the same form with every game unlocked.
- **Same email again** adds another entry to the same entrant.
- **`/bowls/[slug]/e/[token]`** lists that entrant's entries with their picks, "Add another entry",
  any game that reopened and needs a re-pick, and, when `allow_edits` is on, an edit button per
  entry until the lock. After the lock it is read-only and links to the public board.
- **After the lock, `/bowls/[slug]`** is the leaderboard. Late entries are not accepted.

### 6.6 Leaderboard and full sheet (public after the lock)

Per the mock; details that the mock settles:

- **Game strip:** live games, then the next upcoming ones, each with score/clock or kickoff time and
  how many entries picked each side. Tapping a game focuses the board on it; "N live now" returns
  to all live games.
- **Leaderboard:** rank, movement since the live games kicked off, entry name, one pick chip per
  live game (green with +margin when that pick is ahead, pink with −margin when behind, struck
  through with "out" for an eliminated playoff team), total points. When nothing is live the chip
  column is the next game up. On screens ≥561px the next game is always an extra column.
- **Focused game:** the score, the split, and for each of the viewer's entries: how many entries
  ahead have the other side, and where a 10-point win either way would put them.
- **"Your entries":** tapping any entry marks it as the viewer's (stored on the device; several
  allowed). Marked entries get the yellow highlight and are pinned above the list on both tabs.
  Arriving from the private link pre-marks that entrant's entries.
- **Search:** one sticky "find an entry" box filtering both tabs by entry name; results keep their
  true rank.
- **Full sheet:** entries as rows in rank order, games as columns in kickoff order, sticky header
  and sticky entry column, opens scrolled to the live games. Phones: edge to edge, slim entry column
  with rank and points under the name. Desktop: full window width.
- **Freshness:** while any game is live the page re-fetches the board on an interval (builder picks;
  ~30s). No realtime channel.
- **End of pool:** when the final is final, show the winner (existing result-hero pattern) and apply
  the tiebreaker.
- The mock's "nudge the score" buttons are mock-only and are not built.

One server function builds the board (the counterpart of Desperation's `buildBoard()`), and it is
the only path that reads other entries' picks. Before the lock it returns no entries.

### 6.7 Scoring module

A pure module (no I/O), unit-tested with vitest like `lib/desperation/scoring.ts`: game result →
points for a pick; entry totals (finals-only and including live); ranking with ties; tiebreaker;
eliminated-team detection for display. Include a fixture test that replays the real 2025–26
postseason (ESPN JSON saved during design at `.superpowers/fixtures/espn-postseason-2025-final.json`;
plan 1 trims it into `frontend/src/lib/bowl/__tests__/fixtures/`) with hand-checked expected totals
for a few sample entries,
including one whose champion lost in the quarterfinals.

### 6.8 Commissioner (logged in, dashboard)

Bowl Buster becomes a pool type again: add it to `PoolTypes` in `lib/site-settings.ts`, the create
flow, and the `/pools/[id]` dispatch. Pool management page provides:

- Run/refresh the ESPN sync; see last sync time and any errors.
- Game list with include/exclude toggles (before the lock), the computed lock time, and pending
  swap/cancel flags to confirm.
- Playoff seeds 1–12 to confirm or correct, and slot ↔ event assignment when unmatched.
- Settings: entries open/closed, allow edits, public link.
- Entries: list by entrant; fix an email or name; resend the link; remove an entry; disable an
  entrant; see who still owes a re-pick.

Permissions use the existing helpers (`lib/permissions.ts`): pool commissioner or org admin.

### 6.9 Link previews

Use `shareMetadata()` and an `opengraph-image.tsx` built with `lib/og/share-card.tsx`: "open to
join" before the lock, pool status after. Nothing from a private token goes in an image.

## 7. Delivery order

| When | What must work |
|---|---|
| **Mon 2026-12-07** (entries open) | Tables; ESPN setup + refresh sync; pool type wired in; commissioner game list, seeds, settings, open-entries check; entry sheet with bracket and lines; submit + confirmation email with unsent handling; my-entries page; link preview (the link gets texted this day). |
| **Wed 2026-12-09** | Single-game re-pick path and the by-hand swap/cancel/void actions (opt-outs start right after selection); the allow-edits setting. Both only matter before the lock, so they do not wait for later phases. |
| **Fri 2026-12-11** (day before lock) | Lock behavior; leaderboard + full sheet + search + your-entries; live scoring and refresh; sync-detected swap/cancel flags; scoring tests incl. 2025 replay. |
| **Thu 2026-12-17** (day before playoff round one) | Playoff slot matching verified against the real 2026 feed; eliminated-pick display. |
| **Before 2027-01-25** (title game) | Winner display and tiebreaker. |
| **Afterward, separately confirmed** | Drop the 11 empty legacy `bb_*` tables (never `bb_teams`), regenerate types, delete the orphaned `components/pools/create-entry-button.tsx`. |

## 8. Risks to check early

- **How ESPN presents the bracket after selection is unverified** (2025 data was already final when
  inspected): whether quarterfinal events show the bye team before round one finishes, and whether
  `curatedRank` equals the seed for all twelve teams. The design tolerates both being wrong via the
  commissioner's seed and slot overrides; verify on Sunday 12-06.
- **First included game.** ESPN's 2026 list starts with the Celebration Bowl (Sat 12-12, 11:00 AM
  CT), which last year's list did not include. Whether it counts is Drew's call via the
  include/exclude toggle; it moves the lock from Saturday to Tuesday 12-15.
- **Quarterfinal kickoff times** for three games are placeholders in the feed today; the sync must
  keep updating times.
- **Supabase MCP did not connect** in the design session or the review session (timeout). No tables
  can be created until it is reconnected.
- **Email volume.** If the Resend account is on the free tier (100 sends/day), opening day can exceed
  it; see the unsent handling in 6.5.
- **ESPN outage during a live game:** the board shows stale scores with the last-synced time; the
  commissioner has no manual score entry in this design. Accepted for now.

## 9. Left to the builder

Route and file names; exact columns, indexes and constraints; polling interval and sync throttles;
the abuse guard on submit; email copy and layout; how the board payload is shaped and cached; how
the focused-game "what if" ranks are computed (server or client); component breakdown; whether
`lock_at` override is exposed in phase 1.

## 10. What ESPN did on selection day (2026-12-06)

Notes from watching the live feed, for the next season.

- **A bowl can leave the list without being canceled.** On 12-05 the FBS postseason list
  (`groups=80`) had 37 bowls, the first of them the Celebration Bowl (Sat 12-12) with both teams
  TBD. On 12-06, once two FCS teams were named, ESPN moved it to the FCS group (`groups=81`): the
  FBS list went to 36 bowls and the game's event still exists, scheduled. The sync used to leave
  such a row untouched: still included, nobody to pick, still setting the lock time. It is now held
  for the commissioner like a cancellation (`pending_change` `{ kind: 'canceled', unlisted: true }`,
  `unlistedBowls` in `lib/bowl/sync.ts`); dropping it moved the test pool's lock from Sat 12-12 to
  Tue 12-15 4:30 PM CT. The app does not read the FCS group, so the Celebration Bowl cannot be in a
  pool created after 12-06.
- **The list fills in over the afternoon.** At 1:26 PM CT the list had 47 events, 43 of them with a
  TBD team: the four quarterfinals each showed their seeded host, the four First Round games had
  lines but no teams, and four bowls had both teams.
  The count of events with a TBD team fell from 43 (1:26 PM) to 34 (3:06 PM) to 8 (3:46 PM CT).
- **What the list looked like once the matchups were in (3:46 PM CT).** 47 events. 35 of the 36
  bowls had both teams; the San Juan Bowl (Wed 12-16) was still TBD at TBD. The four First Round
  games had both teams and a line; no bowl had a line yet. The seven later playoff events were as
  expected: each quarterfinal with its seeded host and a TBD opponent, both semifinals and the
  final TBD at TBD.
- **Seeds.** `curatedRank` on the twelve playoff teams was the seeds 1 to 12 again (as in 2025):
  the four hosts of the quarterfinals were ranks 1 to 4 and the First Round pairs were 8 v 9,
  5 v 12, 7 v 10 and 6 v 11. ESPN's `seed` field was empty on every competitor. The sync filled
  `playoff_seeds` with no correction needed.
- **Slots.** The four First Round events and the four quarterfinal bowls attached to their slots
  by seed (Peach = 1 seed, Fiesta = 2, Cotton = 3, Rose = 4), and the final attached as the only
  one. The two semifinals (Orange 1-14, Sugar 1-15) stayed unattached, as designed: nothing in
  the feed says which side of the bracket plays in which until teams are named. The sheet names
  them by bracket side meanwhile.
- **A bowl still TBD blocks opening entries** ("doesn't have both teams yet. Wait for it or drop
  it"). On the test pool the San Juan Bowl was dropped to open entries; it can be added again once
  ESPN names its teams, and with entries in every entry then owes a pick on it.
- **Checked end to end on the test pool:** seeds confirmed, entries opened, one entry of 46 picks
  (35 bowls, 11 playoff games) submitted at 375px, the confirmation email accepted by the email
  service, the private link opened, a made-up link refused with a 404.

## 11. What plan 3 decided

Calls made in plan 3 (the lock, scoring and the public leaderboard) where this spec was silent or
the plan differs from it.

- **The lock never moves once it has passed.** Voiding the first game, or ESPN moving its kickoff,
  cannot reopen the pool or hide the board again.
- **The board shows entry names only.** No person's name, email, private link or internal person id
  is sent to a browser by the board.
- **A turned-off person's entries stay on the board.** Turning a person off only stops their
  private link.
- **A pick that is not one of the game's two teams:** in a bowl it is no pick and scores 0. In a
  playoff game it is an eliminated team and loses that game's margin. A voided game scores 0 for
  everyone and shows as void.
- **Ties share a place** (1, 1, 3). The tiebreaker orders tied entries only once the championship
  is final; the scoring code does this now, the winner banner is plan 4.
- **The full sheet ends with a tiebreaker column.** After the lock everything about an entry is
  public.
- **Refresh:** the board asks for new data every 30 seconds while a game is in play (from 10
  minutes before a kickoff until that game is final), every 5 minutes otherwise, and not at all
  while the tab is hidden. ESPN is asked at most once per 30 seconds per pool however many people
  are watching.
- **"Out" shows before the game is played** (a playoff pick on a team already eliminated), since
  scoring already knows it. §7 lists this display under a later date; it cost nothing extra here.
- **No control for overriding the lock time.** The lock is the first counted kickoff.
- **The private link after the lock** shows each entry's place and points and a button to the
  board, and marks those entries as "yours" on that device.
- **Decided during the build:** the board's page is 64rem wide and goes to the window's full width
  only while the full sheet shows.
- **Decided after the final review: the locked board is cached briefly.** Not every board reply is
  `no-store` any more: the locked `200` also tells Vercel's CDN to hold it for 10 seconds
  (`Vercel-CDN-Cache-Control: max-age=10`; the browser sees `max-age=0, must-revalidate`, because
  Vercel caches no reply marked `no-store`), and the server keeps
  a locked pool's entries and picks in memory for 5 minutes. Scores are still read on every request
  that reaches the server. Nothing before the lock is ever cached (the 403 carries no CDN header,
  and nothing is held until the lock has passed). An entry removed after the lock can stay on the
  board for up to 5 minutes.

## 12. Plan 4: the later playoff rounds and the end of the pool

Written 2026-12-07 for Brandon's approval. Plan 4 is the last plan. It needs no new table or column.

### 12.1 Why

Two things are still missing. A playoff pick scores only when its bracket row is matched to ESPN's
game, and today nobody can see a match or fix one. And the pool has no ending: nothing names the
winner, and the pool can never be marked finished (so it can never be archived).

### 12.2 What the real feed showed on 2026-12-07

- Matched correctly by the sync alone: all four first-round games, all four quarterfinals (each to
  its bye seed: Peach = 1 seed, Fiesta = 2, Cotton = 3, Rose = 4) and the championship.
- Not matched: both semifinals. ESPN lists them (event `401874300`, Orange Bowl, Thu 2027-01-14
  6:30 PM CT; event `401874301`, Sugar Bowl, Fri 2027-01-15 6:30 PM CT) with no team named, and the
  sync tells the two apart only by a team. They will match by themselves once ESPN names a
  quarterfinal winner in either one (expected 2027-01-01 or 01-02). Until then those two rows have
  no date.
- Not yet observable: ESPN writing round-one winners into the quarterfinals (from 2026-12-19) and
  quarterfinal winners into the semifinals. Check the commissioner's schedule card after each round.

### 12.3 Approaches considered

1. **Leave matching fully automatic.** No work. If ESPN is late or odd, playoff games never score
   and nobody can do anything about it.
2. **Match by hand only.** Simple to build, and one wrong tap scores a whole round against the wrong
   teams.
3. **Automatic stays the rule; the commissioner can see every match and make one by hand; the teams
   overrule a hand match.** Picked. It is what §6.2 and §6.8 already say, and a mistake by hand
   corrects itself as soon as ESPN names a team.

### 12.4 Matching a playoff game

- **The schedule card shows the match.** Every playoff row says which ESPN game it is matched to
  (the game's name and kickoff), or `Not matched to an ESPN game yet. It matches by itself once ESPN
  names a team in it.`
- **Match by hand.** An unmatched playoff row has a `Match by hand` control that lists ESPN's
  playoff games of that round not matched to another row; the commissioner picks one. The server
  checks it against ESPN's current list before saving: a playoff game of the same round, not matched
  elsewhere in this pool, and, if ESPN already names a team in it, a team that belongs to this row's
  side of the bracket (otherwise it is refused with the reason). Then it syncs, so the date and any
  teams fill in. A hand-matched row whose game has not kicked off has `Unmatch`. Both work before
  and after the lock: a match is not a pick change.
- **The teams overrule the match.** When ESPN names a team in a playoff game and that team belongs
  to a different row than the one holding the game, the sync moves the game to the right row by
  itself, with entries in or not. This is a correction of the match, never a held team change.
- Everything else about a matched row (filling an unnamed team, holding a changed team for the
  commissioner) stays as it is.

### 12.5 The end of the pool

- **Over** means: every counted game is final or voided, and the championship is one of them.
- **The winner banner.** Once the pool is over, the public board shows above the table
  `Winner: <entry name> · <points> points`. When the tiebreaker decided it, a second line says so:
  `On the tiebreaker: guessed 51, the game had 48.` Entries level on points and equally close on
  the tiebreaker are all named (`Winners: A and B`). A voided championship means no tiebreaker:
  places are by points alone.
- **The places below the winner need nothing new.** The board already ranks every entry with the
  tiebreaker applied, so any paid place is read off it; the app does not know how many places pay
  (§2: no money).
- **The private link** keeps showing each entry's place and points; an entry that won says so.
- **Finishing the pool.** Once the pool is over, the commissioner's Settings card names the winner
  and shows `Finish the pool`. It sets the pool to completed, which is what the existing archive
  control needs. It is a button, not automatic, so a late score correction from ESPN can still land
  first. A finished pool is not synced by page loads any more (the commissioner's Sync button still
  works) and its header tag reads `Final`. There is no un-finish.
- **Link preview** after the pool is over: `Final standings are up.` No entry name in the preview
  text or image.

### 12.6 Small items carried from the plan 3 review

- **A bowl that never played stops being "Next".** A game still marked scheduled more than 8 hours
  after its kickoff (the window `gamesInPlay` already uses) is not the board's next game.
- **The commissioner's Sync button takes the sync claim,** so it cannot overlap a background or
  live sync. If one is running, the button says so and asks for another press in a few seconds.

### 12.7 Designer's calls (Brandon may overrule)

- No standings on the commissioner's page: `Open leaderboard` is the standings.
- No winner email: the daily send limit is shared with Desperation.
- Eliminated picks already show as "out" (§11); plan 4 adds nothing there.
- Left out: plan 2's deferred minor review items (they only matter before the lock) and dropping
  the legacy `bb_*` tables (§7, separately confirmed).

### 12.8 Left to the builder

Where the hand-match list is fetched; the shape of the new settings actions; how the sync moves a
game between rows; the banner's layout; component and file names.

### 12.9 What the build decided

- **Moving a game between rows.** `bowl_games` has `unique (bowl_pool_id, espn_event_id)`, so a game
  cannot be on two rows even for a moment. A sync that moves a game first writes the row that gives
  it up with the full detached patch (ESPN event, teams, scores, kickoff and held change cleared),
  then writes the row that takes it. A sync that stops halfway leaves an unmatched row, which the
  next sync fills; it never leaves stale teams to be scored against.
- **Hand match and the same constraint.** Two commissioners matching the same ESPN game to two rows
  cannot both succeed: the database refuses the second and the route answers 409. There is no
  re-read-and-undo step.
- **A known team that only changed sides is not a team change.** Plan 2 applied a home/away flip of
  the same two teams with entries in. The later rounds fill one team at a time, and ESPN can re-order
  home and away when it names the second team. The sync now applies ESPN's sides whenever every
  stored team is still one of ESPN's two; a stored team that was replaced, or that ESPN lists as TBD
  again, is still held for the commissioner. Picks name teams, not sides, so no pick changes meaning.
- **Over means every counted game has a result.** A game counts as done when it is voided, or final
  with both teams and both scores. A final title game with a missing score does not end the pool.
- **A finished pool is not frozen.** `Finish the pool` stops the syncs that page loads start and lets
  the pool be archived. The Sync button, void, un-void and matching still work, so a final score
  ESPN corrects later can be brought in, and the result shown follows the games. There is no
  un-finish.
- **The Sync button waits its turn.** It takes the same claim the background and live syncs take
  (15 seconds) and answers "A sync is already running" while another holds it.
- **The public page's stamp** is rendered on the server, so a tab left open through the last whistle
  reads `Locked` until it is reloaded; the banner and standings on it update by themselves.
- **After each playoff round** the commissioner opens the schedule card and checks that the next
  round's rows are matched, show the right teams and hold no change. The two semifinals had no
  bracket side in ESPN's feed on 2026-12-07 (§12.2), so this check matters most on 2027-01-01.
