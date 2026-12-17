# Drewsbracket (formerly BN Pools)

## Project Overview
A multi-tenant pool management application built with Next.js 16 and Supabase. Pool types: Squares, March Madness blind draw, Golf, NFL Desperation, Bowl Buster.

## Tech Stack
- **Frontend**: Next.js 16 (App Router), TypeScript, Tailwind CSS
- **Backend**: Supabase (PostgreSQL, Auth, RLS)
- **MCP**: Supabase MCP server for database management

## Current Status

Pool-type code and specs (spec files at the repo root, `OVERHAUL.md`) describe each type. Bowl Buster was rebuilt in December 2026 as a public, no-account pick'em (details under "Bowl Buster" below); all four plans (open entries; changes before the lock; the lock, scoring and the public leaderboard; the later playoff rounds and the end of the pool) are built. Spec: `docs/superpowers/specs/2026-12-04-bowl-buster-design.md` (§12 is plan 4).

### Platform features (all pool types)
- [x] Supabase auth (login, signup, logout, forgot/reset password), `is_super_admin` bypasses RLS
- [x] Organizations CRUD, self-service org creation, org membership auto-created on pool join (DB trigger)
- [x] Pools CRUD within orgs; pool statuses draft -> open -> locked -> completed
- [x] Members management for the types people join with an account, blind draw and golf (`/pools/[id]/members`): approve/reject/remove, join links (expiry, max uses), public join page (`/join/[token]`). Squares, Bowl Buster and Desperation have the `Who runs this pool` card on Settings instead
- [x] Pool visibility (`invite_only` / `open_to_org`) and discovery of `open_to_org` pools on the dashboard
- [x] Account settings (`/settings`), user dropdown in the header
- [x] 4-tier role hierarchy (see Role & Permissions System)

## Project Structure

```
pool-manager/
├── .mcp.json                 # Supabase MCP config
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   │   ├── (auth)/       # Login, signup, forgot/reset password pages
│   │   │   ├── (dashboard)/  # Protected pages (dashboard, settings, orgs/[id], pools/[id], admin)
│   │   │   ├── bowls/[slug]/ # Bowl Buster public entry sheet + e/[token] my-entries
│   │   │   ├── api/bowl/     # Bowl Buster routes: submit, entry, entrants, settings, sync, board
│   │   │   ├── desperation/  # NFL Desperation public pages
│   │   │   ├── join/[token]/ # Public join link redemption
│   │   │   └── auth/callback/
│   │   ├── components/       # auth, bowl, brand, desperation, golf, march-madness, members, orgs, pools, settings, squares, ui
│   │   ├── lib/              # bowl, desperation, data, supabase, pools, ...
│   │   └── types/database.ts # Auto-generated types
│   └── .env.local            # Supabase URL + anon key
└── docs/superpowers/         # Specs and plans (Bowl Buster: specs/2026-12-04-bowl-buster-design.md, plans/2026-12-04-bowl-buster-1-open-entries.md, plans/2026-12-05-bowl-buster-2-changes-before-lock.md, plans/2026-12-06-bowl-buster-3-lock-and-leaderboard.md, plans/2026-12-07-bowl-buster-4-playoff-rounds-and-the-end.md)
```

## Database Tables

### Core/Shared
- `profiles` - User profiles with `is_super_admin` flag
- `organizations` - Multi-tenant orgs with `tier` field (free/basic/pro)
- `org_memberships` - User roles in orgs (admin/member)
- `pools` - Pools within orgs
- `pool_memberships` - User membership in pools with `role` (commissioner/member) and `status` (pending/approved)
- `join_links` - Invite links for pools
- `audit_log` - The change history, written only by the database's `record_change()` (see Notes)

### Bowl Buster (`bowl_*`)
`bowl_entrants`, `bowl_entries`, `bowl_games`, `bowl_picks`: RLS on, no policies, so no anon or member access. Only `createAdminClient()` reads/writes them, and every caller authorizes first. `bowl_pools` has two policies: select for any authenticated user (every row, including seeds and `lock_at`) and insert for pool commissioners and super admins (`is_pool_commissioner(pool_id)` or `is_super_admin()`). A column grant narrows the insert: the browser (`authenticated`) may insert only `pool_id`, `public_slug` and `season_year`, every other column starts at its default, and `anon` cannot insert at all (local copy: `supabase/migrations/20261205020000_bowl_pools_insert_columns.sql`). The browser client uses both: the create-pool dialog inserts the row and checks slug availability, and `pools/[id]/page.tsx` reads `public_slug`, `entries_open` and `lock_at` for a non-commissioner (the sheet link and the header tag). No update or delete policy: every later change is made by the admin client, in `POST /api/bowl/settings` (settings, seeds, game changes, lock), in `POST /api/bowl/entrants` (people and notices) and in the sync code in `lib/bowl/server.ts` (sync results, `last_sync_error`, claim), which runs from `POST /api/bowl/sync` and from the background refresh pages start with `after()` (`refreshBowlPoolInBackground` in `lib/bowl/background-sync.ts`, which calls `lazySyncBowlPool`).
- `bowl_pools` - 1:1 with `pools`; `public_slug`, `season_year`, `entries_open`, `lock_at` (+ `lock_at_override`), `playoff_seeds` + `seeds_confirmed`, `allow_edits`, `max_entries_per_email`, sync state (`last_synced_at`, `last_sync_error`, `sync_claimed_at`).
- `bowl_games` - One row per bowl or playoff slot (`espn_event_id` and `kickoff_at` are null for a playoff slot not yet matched to an ESPN event; `round` is `bowl`/`r1`/`qf`/`sf`/`final`): `round`, `bracket_slot`, teams (JSON snapshots), scores/status/clock, `odds_details` (display only), `included`, `voided`, `pending_change` (sync-detected swap/cancel awaiting the commissioner), `reopened_at` (when a bowl was added or its teams changed with entries in: every entry owes a pick on it)
- `bowl_entrants` - One per person per pool (`name`, `email`); `email` stored lowercase, unique per pool; `access_token` IS the credential; `confirmation_sent_at` / `confirmation_error` track the email; `repick_notice_sent_at` / `repick_notice_error` track the re-pick notice; `active` false turns the private link off (the person's entries stay)
- `bowl_entries` - One per entry (an entrant can have several, up to `max_entries_per_email`); `entry_name` unique per pool ignoring case, `tiebreaker` (total points in the title game, 0-200), `verified` (the commissioner's own mark, default false; never sent to a player)
- `bowl_picks` - One row per entry per game (`entry_id`, `game_id`, `team_id`). Absence of a row = no pick
- RPC `bowl_submit_entry(p_bowl_pool_id, p_email, p_name, p_entry_name, p_tiebreaker, p_picks)` - the atomic submit used by `POST /api/bowl/submit` (called with named arguments)
- RPC `bowl_save_entry_picks(p_entry_id, p_entrant_id, p_replace, p_entry_name, ...)` - the one write a player makes to an existing entry, used by `POST /api/bowl/entry` (`saveEntry`, `lib/bowl/entry-save.ts`); it takes the pool's row lock and re-checks the lock time, the owner and the teams
- Legacy `bb_*` tables (`bb_games`, `bb_entries`, `bb_bowl_picks`, `bb_cfp_*`, `bb_pool_games`) are empty and unused by the app; scheduled to be dropped later (separately confirmed). The one leftover writer, `components/pools/create-entry-button.tsx` (inserts into `bb_entries`), is dead code: nothing imports it. **`bb_teams` is still used by March Madness: never drop it**

### NFL Desperation (`nd_*`) — see `nfl-desperation-spec.md`
- `nd_weeks`, `nd_games` - Season-scoped NFL schedule/scores shared across pools (ESPN-synced)
- `nd_pools` - 1:1 with pools; `public_slug`, `season_year`
- `nd_entries` - One per person per pool; `access_token` IS the credential (no auth user)
- `nd_picks` - Absence of row = no pick
- `nd_week_scores` - Computed per entry per week; provisional until week final
- `nd_entries`, `nd_picks` and `nd_week_scores` are server-only, like the `bowl_*` entry tables: row security on, no policy, no privilege for `anon` or `authenticated` (since 2026-12-16, `docs/migrations/2026-12-16-desperation-server-only-tables.sql`, rollback in the file). Only `createAdminClient()` reads or writes them, after the caller's own check

## Key Files to Know

| File | Purpose |
|------|---------|
| `frontend/src/lib/supabase/server.ts` | Server-side Supabase client |
| `frontend/src/lib/supabase/client.ts` | Browser Supabase client |
| `frontend/src/types/database.ts` | TypeScript types (regenerate with MCP) |
| `frontend/src/app/(dashboard)/layout.tsx` | Dashboard layout with header/nav |
| `frontend/src/lib/pools/pool-step.ts` | The four pool steps: one rule per pool type, behind the strip and every status tag |
| `frontend/src/lib/pools/status-view.ts`, `status-actions.ts` | What the status strip says and offers; what its buttons do |
| `frontend/src/components/pools/pool-status-strip.tsx` | The status strip in the pool page header |
| `frontend/src/components/pools/pool-tabs.tsx`, `overview.tsx` | The commissioner's four tabs (`usePoolTab`, `useShow`, `PoolTabs`) and the Overview pieces (`NeedsYou`, `TopList`, `ShareLink`, `Figures`) |
| `frontend/src/lib/pools/needs-you.ts` | What `Needs you` says on Overview: one pure function per pool type |
| `frontend/src/lib/data/site-home.ts`, `lib/pools/site-home.ts`, `components/site-home/` | The super admin's home page: what it reads, its rules, its screen |
| `frontend/src/lib/pools/find-people.ts`, `lib/data/find-people.ts`, `components/site-home/find-anyone.tsx` | `Find anyone` on the super admin's home page: who matches, what it reads, its box (`POST /api/admin/people`) |
| `frontend/src/lib/history/lines.ts`, `lib/data/history.ts`, `components/history/` | The change history: rows into sentences, what is read, the page |
| `frontend/src/components/squares/squares-tabs.tsx`, `grid-people-card.tsx` | The Squares tabs, for one game or many; the people on the grid and their Verified box |
| `frontend/src/lib/display-time.ts` | Every date and time format; each takes its zone (`SITE_TIMEZONE` is Eastern) |
| `frontend/src/components/local-time.tsx` | `LocalTime`, `useViewerZone`: times in the viewer's own zone |
| `frontend/src/components/rename-button.tsx`, `components/pools/move-pool-button.tsx`, `lib/data/move-pool.ts` | Renaming a pool or an organization; moving a pool to another organization |
| `frontend/src/lib/pools/archive.ts` | Pool archiving helpers (`isArchived`, `canArchive`, `partitionArchived`) |
| `frontend/src/components/pools/org-pool-card.tsx` | Org page pool card with archive + delete controls |
| `frontend/src/components/pools/archive-pool-button.tsx` | Archive/unarchive icon button (commissioner/admin) |
| `frontend/src/components/pools/who-runs-card.tsx`, `frontend/src/lib/pools/pool-people.ts` | `Who runs this pool` on the Settings tab; who is listed, who can be removed, who can be added (`getPoolPeople` in `lib/data/pool-people.ts` reads it) |
| `frontend/src/lib/my-links.ts`, `components/links/`, `app/api/my-links/route.ts` | `Email me my links`: who gets which private links, its box, its route |
| `frontend/src/lib/data/invite.ts` | `loadInvite`: what a `/join/<token>` link is for, for its page and its preview |
| `frontend/src/app/(dashboard)/pools/[id]/members/page.tsx` | Members management page (blind draw and golf only) |
| `frontend/src/components/members/member-actions.tsx` | Approve/reject/remove buttons |
| `frontend/src/components/members/generate-link-button.tsx` | Create invite link modal |
| `frontend/src/app/join/[token]/page.tsx` | Public join link redemption |
| `frontend/src/app/(auth)/forgot-password/page.tsx` | Forgot password page |
| `frontend/src/app/(auth)/reset-password/page.tsx` | Reset password page |
| `frontend/src/app/(dashboard)/settings/page.tsx` | Account settings page |
| `frontend/src/components/auth/user-dropdown.tsx` | Header user dropdown |
| `frontend/src/lib/desperation/server.ts` | NFL Desperation: token auth, ESPN sync, `buildBoard()` visibility gating |
| `frontend/src/lib/desperation/playoff.ts` | NFL Desperation: `seasonFinish`, the one place the champion, the Week 18 playoff field and its winner are worked out |
| `frontend/src/lib/desperation/history.ts` | NFL Desperation: per-week season strip cells (`weekCellsForEntry`), same lock gating as the board |
| `frontend/src/components/desperation/standings-panel.tsx` | NFL Desperation standings: ranked list, week strip per player, tap-to-expand week lines |
| `frontend/src/lib/bowl/server.ts` | Bowl Buster: admin-client loaders, `getEntrantByToken`, sheet/entry assembly |
| `frontend/src/lib/bowl/bracket.ts` | Bowl Buster: 12-team bracket slots, seeds, `slotTeams`, `pruneBracket` |
| `frontend/src/lib/bowl/background-sync.ts` | Bowl Buster: `refreshBowlPoolInBackground`, the background ESPN refresh pages start |
| `frontend/src/lib/bowl/sync.ts` | Bowl Buster: ESPN sync planning (`pending_change`, seeds, `lock_at`); `detachedSlotPatch` lets a playoff row go of its ESPN event |
| `frontend/src/lib/bowl/entry-save.ts` | Bowl Buster: `saveEntry` (re-pick and edit through the private link, calls `bowl_save_entry_picks`), `SaveResult` |
| `frontend/src/lib/bowl/game-actions.ts` | Bowl Buster: pure planners for confirming a held change, voiding and un-voiding a game (`planConfirmChange`, `planVoid`, `planUnvoid`) |
| `frontend/src/lib/bowl/repick.ts` | Bowl Buster: `owedPicks`, `reopenedGameIds`, `noticeTargets` (who owes a pick, who gets the notice) |
| `frontend/src/lib/bowl/entrant-admin.ts` | Bowl Buster: `planEntrantUpdate` (name and email fixes), `EMAIL_IN_USE_ERROR` |
| `frontend/src/lib/bowl/entry-rules.ts` | Bowl Buster: entry state (`not_open`/`open`/`locked`), `openEntriesBlockers`, submission validation, `normalizeEntryName` |
| `frontend/src/lib/bowl/send.ts` | Bowl Buster: `sendConfirmation` (emails the private link; `EMAIL_SEND_TIMEOUT_MS` = 8s), templates in `lib/bowl/emails.ts` |
| `frontend/src/lib/bowl/submit-view.ts`, `sheet-view.ts` | Bowl Buster: pure client-safe view logic for the sheet and submit replies |
| `frontend/src/lib/bowl/scoring.ts` | Bowl Buster: scoring (`scorePick`, `standings`, `eliminatedTeams`, `poolOver`, `outcome`), the only place points, ranks and the winner are worked out |
| `frontend/src/lib/bowl/board.ts` | Bowl Buster: `loadBoard` (the one reader of other entries' picks, only after the lock), `assembleBoard`, `entryStandings` (a person's place on the private page) |
| `frontend/src/lib/bowl/board-view.ts` | Bowl Buster: pure display helpers for the board (`ordinal`, `plain` with the real minus sign, `pollDelayMs`, `winnerLines`) |
| `frontend/src/lib/bowl/slot-match.ts` | Bowl Buster: pure rules for matching a playoff row to an ESPN game by hand (`slotOptions`, `planMatch`, `canUnmatch`, `planUnmatch`, `MATCH_ERRORS`) |
| `frontend/src/components/bowl/slot-match-dialog.tsx` | Bowl Buster: the `Match by hand` dialog on the schedule card |
| `frontend/src/components/bowl/board/winner-banner.tsx` | Bowl Buster: the winner banner on the leaderboard once the pool is over |
| `frontend/src/components/bowl/board/` | Bowl Buster: the public leaderboard (`bowl-board.tsx`, `use-board.ts` refresh, `full-sheet.tsx`, `use-my-entries.ts` "yours" marks, `mark-mine.tsx`) |
| `frontend/src/app/api/bowl/board/route.ts` | Bowl Buster: `GET ?slug=`, the board payload once locked (403 before), polled by `use-board.ts` |
| `frontend/src/lib/data/bowl.ts` | Bowl Buster: `getBowlData` for the commissioner view (admin client) |
| `frontend/src/app/bowls/[slug]/page.tsx` | Bowl Buster: public entry sheet page (`generateMetadata`; image in `opengraph-image.tsx` beside it) |
| `frontend/src/app/bowls/[slug]/e/[token]/page.tsx` | Bowl Buster: private my-entries page (the emailed link); `.../new/page.tsx` adds another entry; `.../edit/[entryId]/page.tsx` edits one (the sheet in edit mode) |
| `frontend/src/app/api/bowl/` | Bowl Buster routes: `submit`, `entry`, `entrants`, `settings`, `sync`, `board` |
| `frontend/src/components/bowl/entry-sheet.tsx` | Bowl Buster: the entry sheet (bowls + bracket + tiebreaker); `bracket-picker.tsx`, `entry-done.tsx` alongside |
| `frontend/src/components/bowl/use-draft.ts`, `pending-entry.ts` | Bowl Buster: draft saved on the device (`bowl-draft:<slug>`) and pending-submit marker (`bowl-pending:<slug>`) |
| `frontend/src/components/bowl/my-entries.tsx` | Bowl Buster: my-entries view |
| `frontend/src/components/bowl/repick-form.tsx` | Bowl Buster: the `Needs a pick` block on the private page (one pick per reopened game) |
| `frontend/src/components/bowl/bowl-content.tsx` | Bowl Buster: commissioner view entry point; cards in `bowl-games-card.tsx`, `bowl-seeds-card.tsx`, `bowl-settings-card.tsx`, `bowl-entrants-card.tsx`; `entrant-manage-dialog.tsx` fixes a person |
| `frontend/src/lib/supabase/admin.ts` | Service-role client (server only; callers do their own authz) |
| `frontend/src/lib/site.ts` | The site's own address (`siteOrigin`, `siteHost`) and email identity (`emailFrom`, `emailFooter`), all from `NEXT_PUBLIC_APP_URL` |
| `frontend/src/app/desperation/[slug]/e/[token]/page.tsx` | NFL Desperation player page (Picks / Board / Standings) |

## Role & Permissions System

### Role Hierarchy (Top to Bottom)

1. **Super Admin** (`profiles.is_super_admin = true`)
   - Full access across all orgs, bypasses RLS
   - Can create organizations

2. **Org Admin** (`org_memberships.role = 'admin'`)
   - Full org control: settings, members, billing (future)
   - Can create/delete pools
   - Can appoint other admins
   - Implicit commissioner on ALL pools in org
   - Can appoint pool commissioners

3. **Pool Commissioner** (`pool_memberships.role = 'commissioner'`)
   - Pool-specific management (multiple commissioners allowed per pool)
   - Manage pool members (approve/reject/remove)
   - Pool settings (visibility, activation, completion)
   - Enter scores, manage games
   - **Cannot** delete pool (only org admin can)
   - **Cannot** appoint other commissioners (only org admin can)

4. **Member** (`org_memberships.role = 'member'` / `pool_memberships.role = 'member'`)
   - Invited via pool join links
   - Auto-added to org membership when joining pool
   - Make picks, view standings

### Permission Check Pattern (Frontend)

```typescript
const isOrgAdmin = orgMembership?.role === 'admin' || isSuperAdmin
const isPoolCommissioner = poolMembership?.role === 'commissioner' || isOrgAdmin
```

### Key RLS Helper Functions

- `is_org_admin(org_id)` - Check if user is org admin
- `is_pool_commissioner(pool_id)` - Check if user is pool commissioner (direct OR via org admin)

## Bowl Buster Scoring

Pick the outright winner of every bowl and of the full 12-team playoff bracket. A correct pick scores +margin of victory, a wrong pick -margin, a tie scores 0, a voided game scores 0 for everyone. Tiebreaker: total points in the title game (`bowl_entries.tiebreaker`).

`frontend/src/lib/bowl/scoring.ts` is the one place a point value, a total, a rank or an eliminated team is worked out (pure, no I/O); the server, the browser and the tests all import it, and no component re-derives a point. `standings(games, entries, hypo?)` returns one row per entry; entries level on points share a place (1, 1, 3), and the tiebreaker orders them only once the title game is final.

A pick counts only while its team is one of the game's two current teams (`missingPicks` / `owedPicks` in `lib/bowl/entry-rules.ts` and `lib/bowl/repick.ts` state the rule; `scorePick` applies it). In a bowl a pick that does not count is no pick and scores 0; in a playoff game it is an eliminated team and loses that game's margin. Spec: `docs/superpowers/specs/2026-12-04-bowl-buster-design.md`.

## Running the Project

```bash
cd frontend
npm run dev
# Opens at http://localhost:3000
```

## Supabase MCP Commands

The MCP server is configured in `.mcp.json`. Use these tools:
- `mcp__supabase__execute_sql` - Run queries
- `mcp__supabase__apply_migration` - Apply schema changes
- `mcp__supabase__generate_typescript_types` - Regenerate types
- `mcp__supabase__list_tables` - View tables
- `mcp__supabase__get_advisors` - Check for security issues

## Notes

- Dev server runs on http://localhost:3000
- Super admin account is set up (user set `is_super_admin = true` manually)
- Pool statuses: draft -> open -> locked -> completed
- Pool archiving: `pools.archived_at` (NULL = active) is a shelving flag independent of `status`. Only completed pools can be archived from the UI; commissioners and org admins may archive/unarchive. Archived pools are hidden from the dashboard and default org listing; `/orgs/[id]?archived=1` shows an Archived section. Direct links and public pages are unaffected.
- Pool status, every pool type: four steps, `Setting up`, `Accepting entries`, `In progress`, `Finished` (`lib/pools/pool-step.ts`, the one rule). The pool page strip, the dashboard and the organization page all use it (`loadPoolSteps`, `lib/pools/load-steps.ts`, for the lists), because `pools.status` means something different in each type: a Bowl Buster or Desperation pool stays `open` after it locks, squares go by the names on the grid and `numbers_locked`, the blind draw by `draw_completed`. Only `completed` is taken as stored. Never show `pools.status` itself
- Pool status strip (`components/pools/pool-status-strip.tsx`, in the pool page header): the one place a commissioner changes a pool's status. What it says and offers is worked out in `lib/pools/status-view.ts` (pure, one function per pool type: now, next, what is in the way, one button and sometimes a second); what a button does is in `lib/pools/status-actions.ts`, which uses each type's own route. Every button asks first. Members see only the four steps. Do not put a status button anywhere else. Spec: `docs/superpowers/specs/2026-12-17-pool-status-strip-and-times-design.md`
- Commissioner tabs (Squares, Bowl Buster, Desperation): `Overview`, `Entries` (`Grid` in Squares), `Games`, `Settings`, in the header sheet under the status strip, kept in the address (`?tab=games`). `pools/[id]/page.tsx` builds the header once and hands it to the type's content component for a commissioner; a member, the blind draw and golf get it in its own card, with no tabs. Every panel stays mounted, so typed text and a running email send survive a change of tab. A new card goes on one of the four tabs; something that waits for the commissioner goes in `needs-you.ts`. Same words everywhere: `Share link`, `Check scores now`, `Load the schedule`, `Add people`, `Rules for this pool`. College Football Squares keeps `Load games from ESPN` / `Update games from ESPN`, which never touches a score. Spec: `docs/superpowers/specs/2026-12-17-commissioner-tabs-design.md`
- Site Settings (`/admin/settings`, super admin): which of the five pool types the create-pool dialog offers (`site_settings.enabled_pool_types`, read through `poolTypesFrom`, `lib/site-settings.ts`). Turning a type off leaves its pools alone. The old NFL games template screen is gone (nothing read it; its row `nfl_playoff_games` is unused)
- Deactivating a user (`POST /api/admin/users`, super admin; never yourself or another super admin) does two things together: `profiles.deactivated_at`, which closes every page at once (`lib/supabase/middleware.ts`), and a Supabase Auth ban, which stops signing in and stops a session kept in a browser from being renewed (one already open can still reach the database until its access token runs out, at most an hour). If the second write fails the first is put back. The login form sends a banned person to `/account-deactivated`. It does not touch a Bowl Buster or Desperation private link: turn that off in the pool
- Home page for the super admin (`/dashboard`, `components/site-home/`): what needs them across every pool, what is coming up, every pool by organization, and whether scores and emails work. Everyone else gets the dashboard below. `getSiteHome` (`lib/data/site-home.ts`) uses the admin client, so the page checks `is_super_admin` first; it starts no ESPN sync and returns no email address or token. The lines come from `needs-you.ts`, so a new one belongs there (only `numbersNeed` and `joinNeeds` in `lib/pools/site-home.ts` are home-only), with `urgent: true` when something is broken or about to be too late. A pool that cannot be read says so on its own row. A link to a pool can carry a list filter (`?tab=entries&show=unverified`) or one person (`?tab=entries&person=<id>`: the entrant's, entry's or square's id, never a name, email or token). For the super admin the menu says `Home`, with no `Organizations`, and `/orgs` sends here. Spec: `docs/superpowers/specs/2026-12-17-site-home-design.md`
- Change history (super admin only: `Latest changes` on the home page and `/admin/history`; `getHistory`, `latestChanges`, `lib/data/history.ts`): the database writes it. `record_change()` (`docs/migrations/2026-12-17-change-history.sql`) runs once per statement on the tables listed there, records only the columns listed for each (a new column or a new table is not recorded until it is added, and its words go in `lib/history/lines.ts`), never a token, pick or score table, and any error inside it is swallowed, so it can never stop a save. Who: `auth.uid()` for a write from a screen. A server route that acts for a signed-in person writes with `createAdminClient({ actor: userId })`; with no actor nothing is recorded, so a sync, a player on a private link and the follow-up of a change (cleared picks, reset games, invites after adding people) must stay on the plain `createAdminClient()`. `audit_log` is append-only: the service role can only read it and the browser has no right to it at all, and a line keeps its names after its pool is deleted. Sentences never hold an email address. Spec: `docs/superpowers/specs/2026-12-17-change-history-design.md`
- Renaming and moving (`Name and organization` card, `pool-details-card.tsx`: on Settings, or at the foot of a blind draw or golf page; also under `Manage` on the super admin's home page): whoever runs a pool can rename it, an organization's admins rename the organization on its page (`RenameButton`, one rule for a name in `lib/pools/names.ts`), and only the super admin moves a pool (`MovePoolButton`, `GET`/`POST /api/admin/move-pool`). A rename never touches a slug. A move changes only who runs the pool: the old organization's admins lose it unless kept as commissioners, and the new one's gain it (`moveTargets`, `lib/pools/move-pool.ts`). `movePool` (`lib/data/move-pool.ts`) adds the people first and moves last, so a failure leaves the pool where it was. Spec: `docs/superpowers/specs/2026-12-17-rename-and-move-design.md`
- Dropdowns: every one is `components/ui/select` (Radix), so its list looks like the site; a plain `<select>` fails `lib/__tests__/no-plain-dropdowns.test.ts`. It has no empty value, so an "all" choice needs a word of its own (`ALL` in `history-filters.tsx`)
- Pool status in a list (`PoolStatusTag`) is plain words with a small square and no box, because the buttons beside it are outlined boxes. Never give it a border
- Find anyone (super admin's home page; `POST /api/admin/people`, which checks `is_super_admin` before it reads): every player in every pool, names on the squares grids, and accounts. `findPeople` (`lib/pools/find-people.ts`) joins one person's pools by email only; a name with no email (squares, the 2026 blind draw) is its own result, `Name only, no email`, joined only to the same name without an email elsewhere. `findAnyone` (`lib/data/find-people.ts`) reads each list in full (`readAll`) or fails, names its columns, and never reads a token, a pick or a score. A new pool type needs a list there. Spec: `docs/superpowers/specs/2026-12-17-find-anyone-design.md`
- Front page (`/`, `app/(auth)/page.tsx`) and `Email me my links` (`components/links/`): most people who reach the site's address are players with no account looking for their picks, so `Playing in a pool?` comes before `Running a pool?`. `POST /api/my-links` takes an email and answers `{ ok: true }` for every address before anything is looked up (`after()`), so neither the words nor the wait says who is in a pool. `sendMyLinks` (`lib/my-links.ts`) emails one message with the private link of every Bowl Buster and Desperation pool that address is active in, archived pools left out; a new pool type with private links needs a list there. Repeats: the pool's own stamp (`confirmation_sent_at`, `invite_sent_at`) is claimed before the send and put back if it fails (2 minutes), plus 5 a day per address and 20 an hour per connection. The box is also on sign-up (not when `next` is set: an invite link does need an account), in `LostLink` on the Bowl Buster public page, and on the dashboard of someone in no organization. The front page names no pool. Spec: `docs/superpowers/specs/2026-12-17-front-page-and-my-links-design.md`
- Words for screen readers only (`sr-only`) inside a row that scrolls sideways need `relative` on that row, or they are not clipped and the whole page becomes wider than a phone (`game-strip.tsx`)
- Dashboard (`/dashboard`): an organization admin sees every pool in their organization, on its list or not. Someone in no organization (mostly players who made an account they did not need) sees where they already play (`getPlayerPools`, `lib/data/player-pools.ts`: matched on their confirmed sign-in email, links to the public pages only, never a private link)
- Finishing is always a commissioner's click, in every pool type; golf no longer finishes by itself. There is no un-finish
- Dates and times (`lib/display-time.ts`, `components/local-time.tsx`): on screen they are in the viewer's own zone with its short name (`<LocalTime at={iso} />`, or `useViewerZone()` plus a `fmt*` function); an email or a preview image, which has no viewer zone, says Eastern (`SITE_TIMEZONE`). Every `fmt*` function needs its zone passed, so a new caller has to choose. The server and the first paint are Eastern, then the browser switches. `POOL_TIMEZONE` (`lib/desperation/schedule.ts`, Central) is the Desperation lock rule, noon Sunday Central, not a display setting: never change it. An ESPN game whose time is not set is read in Eastern for its day (`dayZone`, `lib/bowl/format.ts`). Tests run as a viewer in Central (`vitest.config.ts`)
- No money wording anywhere on the site, "pays" included (say "counts" or "winner"); `lib/__tests__/no-money-wording.test.ts` reads all page text, labels and messages and fails on one. Column names such as `payout` stay
- Game statuses: scheduled -> in_progress -> final
- Dark mode disabled in `globals.css` (app uses light theme only)
- Visual system: see `DESIGN.md` ("The Break-Room Sheet") and `PRODUCT.md`. Use the named tokens (`ink`, `paper`, `desk`, `rule`, `ledger`, `stamp`, `hl-*`) and `components/brand/*` (`PublicShell`, `Stamp`, `Wordmark`), never raw Tailwind palette classes; no nested cards or colored side borders
- Site address: one setting, `NEXT_PUBLIC_APP_URL` (Vercel env, inlined at build: redeploy after changing it), read only through `lib/site.ts`. It sets email links, the preview-image base (`metadataBase`), the email sender (`Drewsbracket <noreply@<host>>`, `www.` dropped) and the email footer (the address alone, no site name). A local, preview (`*.vercel.app`) or IP address keeps the fallback sender `noreply@pools.brandon-nance.com`. So does `drewsbracket.com` for now (`TOO_NEW_TO_SEND` in `lib/site.ts`): it was registered on 2026-12-13 and its first email went to junk in iCloud, so emails keep the old sender until the domain has some age. The sender domain must be verified in Resend before the setting points at it, or every email fails. Browser share links use `window.location.origin`. Product name: `Drewsbracket` (one word; formerly BN Pools), spelled once as `SITE_NAME` in `lib/site.ts`; `BRAND_NAME` (`components/brand/wordmark.tsx`) re-exports it for tab titles, preview text and page footers. Never type the name anywhere else. The logo is shapes, not text: `components/brand/logo-art.ts` is the one copy (`Wordmark`, `GridMark` and the preview images draw from it; `app/icon.svg` repeats the grid and a test keeps them the same), so a rename also needs its letters redrawn. Original artwork: `docs/brand/drewsbracket-logo-original.png`. The site moved to `drewsbracket.com` in December 2026. Every page on the old `pools.brandon-nance.com` redirects for good to the same page on the new address (`redirects()` in `next.config.ts`), because emailed private links and shared pages point at it; `/api` and `/_next` are still answered there, so a page opened before the redirect can still save. Never remove that rule, the old domain in Vercel or its DNS record
- Link previews (iMessage/texts): page titles and preview text go through `shareMetadata()` (`lib/share-metadata.ts`); preview images are `opengraph-image.tsx` files rendered with `lib/og/share-card.tsx` (fonts in `frontend/assets/og/`). A page that sets preview text but has no image file in its own folder must pass `image`, because Next.js drops the parent folder's image. Images show only what the page shows a signed-out visitor; never put a private token in an image URL
- Join requests go to "pending" status, commissioners approve via `/pools/[id]/members` (blind draw and golf)
- Who runs a pool (Squares, Bowl Buster, Desperation; `playersNeedNoAccount`, `lib/pools/pool-people.ts`): their players have no account, so a pool membership only ever means running the pool. The `Who runs this pool` card on Settings lists the commissioners and the organization's admins (who run every pool without being on its list). Only an organization admin or super admin sees `Add a commissioner`, `Remove` and who asked; the database refuses anyone else. Someone outside the organization gets an invite that works once, for 7 days: they open `/join/<token>` (`You're invited to help run`), then wait under `Asked to help run this pool`. `/pools/<id>/members` sends to `?tab=settings`, and the pool page has no `Manage members` or `Request to Join`. A change the row rules refuse comes back as no rows and no error, so every write on the card asks for the row back. Spec: `docs/superpowers/specs/2026-12-17-who-runs-this-pool-design.md`
- Hybrid org membership: joining a pool auto-creates org membership (DB trigger)
- Pool visibility: `invite_only` (default) or `open_to_org` (discoverable by org members)
- Pool creation auto-creates commissioner membership for the creator (DB trigger: `pool_commissioner_trigger`)
- Self-service org creation: Any authenticated user can create organizations via the dashboard
- Org roles: `admin` (full control) or `member` (read-only) - note: renamed from previous "commissioner" terminology
- Pool types in `pools_type_check`: bowl_buster, squares, golf, march_madness, nfl_desperation — extend the constraint when adding a type
- Squares "College Football" event type (merged 2026-12-08): the pool opens for sign-ups before its games exist; `Load games from ESPN` adds either the 11 playoff games (default; the championship pays halftime too) or every bowl and the playoff. Rounds `cfb_bowl`, `cfp_r1`, `cfp_qf`, `cfp_sf`, `cfp_final`; `sq_games.included` leaves a game out (hidden publicly, no winners, never blocks `Finish the pool`); `sq_pools.scores_synced_at` throttles the server-side ESPN score refresh that page views start; a game with a TBD team cannot be scored. Unique `(sq_pool_id, espn_game_id)`. Database guards: numbers cannot be unlocked or re-drawn once locked (`sq_pools_guard_locked_numbers` trigger), one final winner of each kind per game (`sq_winners_final_per_game_unique`). Migration copies: `docs/migrations/2026-12-06-squares-*.sql`
- Squares ESPN scores (December 2026 audit, branch `squares-audit-rest`): NFL playoffs and March Madness pools refresh from ESPN on page views like College Football (`refreshesScoresOnView`, `lib/squares/refresh-scores.ts` per-game path), one claim per pool per minute, each due game fetched by its ESPN id (`fetchEspnGameById`, `lib/squares/espn-game.ts`; one reader for ESPN replies, `mapCompetition` in `espn-competition.ts`, holds the "a period counts only once the game is past it" rule). A game is due every minute from 5 minutes before kickoff to 30 after while not final; a linked game with no kickoff time, or still scheduled 30+ minutes past it, is checked on the half-hour slot. `linksGamesToEspnById` (`lib/squares/event-types.ts`) is the one rule for which games link by id (not single-game pools, not College Football). Linking goes through `POST /api/squares/game-teams` (commissioner of the game's own pool; unknown id 422, ESPN down 502): a linked game always takes ESPN's teams in ESPN's order (NFL nicknames, March Madness full names) and ESPN's kickoff time; linking a game that has started writes ESPN's scores and settles winners too. `Sync now` is `POST /api/squares/sync-score { sqGameId }`, a server write saved as the site after the commissioner check (so the change history never says they typed ESPN's score); the browser never writes ESPN scores. `espnScorePatch` (`lib/squares/live-sync.ts`) is the one rule for what an ESPN reply writes (a scheduled reply writes names and kickoff time only). Single-game (Super Bowl) pools stay hand-entered
- Squares public page (`app/view/[slug]`) names its columns, and its realtime winners and score changes are filtered to the pool's games (`onPoolGameRows`, at most 100 ids). Migration `docs/migrations/2026-12-08-squares-public-access.sql` (anon column-level SELECT on `sq_squares`, anon write and MAINTAIN privileges revoked, legacy member square policies dropped, `replace_sq_game_winners` row lock and square-in-pool check) was applied to production on 2026-12-09 (snapshot `backup_20261209a` first; the rollback is in the file). Checked after: a signed-out visitor's live square updates still arrive, carrying only `id, sq_pool_id, row_index, col_index, participant_name`; the public key is refused `verified` and `select *` on `sq_squares`. Anything reading `sq_squares` with the public key must name those columns
- NFL Desperation players have NO auth account: each `nd_entries.access_token` is a private URL. Other players' picks, counts, and scores are read only through `buildBoard()`, which hides ALL of them until the Sunday-noon-CT week lock; season totals sum finalized weeks only, and only Weeks 1 to 17 (`nd_pools.grand_prize_week`)
- NFL Desperation private links: a player's link goes only to that player's email. `getDesperationData` (`lib/data/desperation.ts`) sends the commissioner page a `url` for the viewer's own entry only (matched by sign-in email), and every link only to a super admin; the raw token never leaves the server, and no reply from `/api/desperation/entries` carries a link. A commissioner can still email a player their link again (`resendTo`). Commissioners also play, so keep it this way
- NFL Desperation reads that feed a score or a total are complete or they throw (`readAll`, `lib/desperation/read.ts`: pages past the API's 1,000-row cap; needs `{ count: 'exact' }` and a unique order). `recomputeWeekScores` writes nothing when any read fails, the week then stays unfinished, and the next visit tries again. A board that cannot be read is an error page (`desperation/[slug]/e/[token]/error.tsx`), never zeros
- NFL Desperation refresh on a visit (`getFreshWeekGames`, `lib/desperation/server.ts`; the player page, the board route and the pick route before it checks the lock): every 45 seconds while a game is in play or a finished week is not yet scored, and every hour otherwise while the week is not final (`SCHEDULE_STALE_MS`), because kickoffs move and Week 18 is loaded with one stand-in time (Saturday 11 pm Central) for every game. If ESPN fails, the stored times are used. The refresh keeps `nd_weeks` first and last kickoff in line with the games and never moves `lock_at`; only the commissioner's schedule sync does
- NFL Desperation picks on screen (`components/desperation/use-picks.ts`): each game is on its own (a save's answer changes only its own game), one save per game is on its way at a time and a tap made meanwhile is sent when it ends, and a board refresh never overrules a tap or save made after it was asked for. A save with no answer gives up after 20 seconds and the board is read again
- NFL Desperation standings show a week strip per player (`BoardEntry.weekly`, weeks ≤ current, never future): finished weeks from `nd_week_scores`, unfinished weeks scored live; each week cell obeys the same lock gate (`result: null` = hidden). Dots on phones, point pills from `md` up, beside the name only from `lg` up (17 weeks leave no room before that)
- NFL Desperation end of season (rules 12 to 16; spec `docs/superpowers/specs/2026-12-16-desperation-week-18-design.md`): `seasonFinish` (`lib/desperation/playoff.ts`) works out the champion, the playoff field (10th place or better after Week 17, ties included, active entries only) and the Week 18 result from `nd_week_scores` every time; nothing is stored, and the player page and the commissioner page both use it. It is null until Week 17 is final, and its `result` is null until Week 18 is final. First place is shared on ties, and nobody is named when the best score is zero. Everyone may pick Week 18; a non-qualifier's points count nowhere and they are listed under `Playing for fun` on the Week 18 board. Commissioners play too, so their page shows no Week 18 points before it is final
- NFL Desperation `Finish the pool` (status strip, `pool_status: 'completed'` in `POST /api/desperation/settings`): refused until Week 17 and Week 18 are both final (`seasonOver`, `lib/desperation/playoff.ts`). It closes joining; private links, the board and the standings stay up
- NFL Desperation weeks are finished by visits: `getFreshWeeks` (`lib/desperation/server.ts`, the player page and the board route) also refreshes any earlier week still unfinished, since a visit otherwise refreshes only the current week (Weeks 2 and 3 of 2026 waited over 37 hours)
- Pool roles: `commissioner` (manage pool) or `member` (participate only) - stored in `pool_memberships.role`
- Access rules held by the database since 2026-12-16 (`docs/migrations/2026-12-16-access-tightening.sql`, rollback in the file): only an org admin of the pool's org or a super admin can add a commissioner or change `pool_memberships.role` (`guard_pool_membership_role` trigger), and a membership cannot be moved to another person or pool; only a super admin can move a pool to another org (`guard_pool_org`); only a super admin or the service role writes `bb_teams`, so server code that adds a team uses `createAdminClient()` after its own commissioner check
- `gp_entries`: `edit_token` and `edit_token_expires_at` are readable by the service role only, and `participant_email` and `verified` never by `anon`. Every read names its columns (`select('*')` is refused, count queries included; a test, `lib/golf/__tests__/entry-columns.test.ts`, checks this), and a new column needs a column grant before the browser can read it
- Security headers go on every response from `next.config.ts` (no framing by any site, `nosniff`, referrer is the origin only for other sites). The content policy does not restrict scripts or connections
- Every commissioner/admin screen, in every pool type, must work at 375px wide: no sideways-scrolling tables hiding controls (stack rows under `md`; a table too wide for a tablet stacks under `lg`, as the Bowl Buster Entries and Schedule cards, `components/bowl/bowl-entrants-card.tsx` and `bowl-games-card.tsx`, do)
- Bowl Buster has no player accounts: `/bowls/<slug>` is public and `/bowls/<slug>/e/<token>` is the private link. `bowl_entrants.access_token` IS the credential and is delivered by email only (`sendConfirmation`); no API response, page, log line or image URL carries a token except pages already under that token's URL. Token pages are `noindex`
- Bowl Buster: before the lock, nothing about any entry other than the viewer's own is returned to a browser except the pool's entry count
- Bowl Buster sync (`lib/bowl/sync.ts`, `POST /api/bowl/sync`): once a pool has any entry, it never applies a team change or cancellation by itself: it records `bowl_games.pending_change` for the commissioner. While entries are closed AND the pool has no entries, a team change is applied directly (the row takes ESPN's teams and any older `pending_change` is cleared), since no pick depends on it; with entries open it is held even at zero entries (close entries and sync again to apply it). A null entry count is read as "has entries". A change of sides alone is always applied (picks name teams, not sides): every stored team is still one of ESPN's two, whether the same two teams flipped or one known team moved as ESPN named the second (`sidesOnly`; the later playoff rounds fill one team at a time). A team change is a stored team ESPN replaced or now lists as TBD. A cancellation is always held. ESPN API source and assumptions: spec §6 and §8
- Bowl Buster background refresh (`refreshBowlPoolInBackground`, `lib/bowl/background-sync.ts`): a page load starts an ESPN sync after its response is sent when the last sync is over 15 minutes old (`BACKGROUND_SYNC_STALE_MS`), so that visitor sees the last sync and the next one sees the refresh. Four callers: the public sheet while entries are open, the private-link pages (my entries, new, edit) until the lock, the commissioner's pool page at any time, and `loadBoard` after the lock when no game is in play. A pool never synced is left alone (the first sync is the commissioner's button), and a burst of loads makes one ESPN call (the claim, `CLAIM_TTL_MS`). The same hold rules apply as for any sync
- Bowl Buster games that count (`bowl_games.included`): before the lock a bowl can be dropped at any time (its picks are deleted and any held change is cleared) and added when both teams are known and it has not kicked off, with entries in or not; adding one with entries in sets `reopened_at` and every entry owes a pick on it (`includeChange` in `lib/bowl/settings.ts`, used by the settings route and the schedule card). After the lock nothing can be added or dropped, only voided. A toggle to the state the bowl already has writes nothing (`planSetIncluded`), so a repeated add never resets `reopened_at`. A bowl ESPN lists after entries open or after the first entry comes in synced as dropped
- Bowl Buster sync and a bowl ESPN stops listing (`unlistedBowls` in `lib/bowl/sync.ts`): an included, unfinished bowl whose ESPN event is missing from the list is held as `pending_change` `{ kind: 'canceled', unlisted: true }` (the card says ESPN no longer lists it; the commissioner drops it before the lock or voids it after); the next sync that lists it again clears it. Never raised for a playoff game, or when ESPN lists fewer than half of the pool's ESPN games (a broken reply). Seen on 2026-12-06 with the Celebration Bowl: spec §10
- Bowl Buster sync never raises a `pending_change` on a dropped row (it takes ESPN's teams directly) or a voided row (it keeps its stored teams)
- Bowl Buster held changes are confirmed from the schedule card (`confirm_change` in `POST /api/bowl/settings`, carrying what the commissioner saw, `seenOf`; a changed-again change is refused with a 409). Before the lock a bowl team swap writes the new teams, deletes the picks on the departed team, keeps picks on the team that stayed and sets `reopened_at`; a canceled bowl is dropped. After the lock a swap or cancellation voids the bowl instead. A playoff swap writes the new teams and a canceled playoff game is refused. There is no typing a team in by hand: the commissioner presses Sync, drops the game or voids it
- Bowl Buster schedule card: after the lock, a bowl row with a held change shows only `Void this game`; a held change the rules always refuse (a canceled playoff game, or a bowl swap where ESPN has not named both teams) shows the reason and no button; a dropped bowl shows no held change and no void control
- Bowl Buster schedule card: a disabled Include box shows its reason as visible text
- Bowl Buster re-pick (a pick for each game a person owes) and edit (the whole entry) run until the lock even while entries are closed, since closing entries only stops new entries; `allow_edits` adds the whole-entry edit (`Edit picks`), while a re-pick of an owed pick is always allowed. Both go through `POST /api/bowl/entry`
- Bowl Buster "owes a pick" is derived, never stored: the one rule for whether a pick counts is under "Bowl Buster Scoring" above
- Bowl Buster commissioner fixes (`POST /api/bowl/entrants`): `remove_entry` removes the person only when they have no entries left, and keeps the person when that count cannot be read. `update_entrant` fixes a name or an email; fixing an email makes a new private link, emails it, and the old link stops working; the reply never carries the token, and says `emailed: false` (the change still saved) when the email did not go out for any reason. `set_active` false turns a person's private link off and stops that email adding entries; their entries stay in the pool
- Bowl Buster verified mark: one checkbox per entry in the Entries card (`set_verified` in `POST /api/bowl/entrants`, `bowl_entries.verified`, `docs/migrations/2026-12-16-bowl-entry-verified.sql`), with a count and a `Not verified only` switch. It is a label only, changeable at any time, and reaches no player: anything that reads `bowl_entries` for a player names its columns. As in every pool type, the site says only Verified or Unverified and never mentions money. Spec: `docs/superpowers/specs/2026-12-16-bowl-entry-verified-design.md`
- Bowl Buster notice: `POST /api/bowl/entrants` action `notify_repick { mode: 'new' | 'all', after? }`, sent only by the commissioner's `Email them` button, one email per person, counted against the shared free Resend quota. The card continues a run with the `after` cursor; each person is claimed (their `repick_notice_sent_at` stamped by compare-and-swap) before their email is sent and the stamp is put back if the send fails, so two overlapping runs cannot email one person twice; "Remind everyone" skips anyone notified in the last 10 minutes (`REPICK_REMIND_COOLDOWN_MS`); no notice is sent once picks are locked (the card hides its email buttons then); a run stops at the first daily- or monthly-quota reply. A stored send error (confirmation or notice) has the private link taken out before it is saved, and the senders log only a fixed phrase
- Bowl Buster `set_seeds` (only possible before any entry, entries closed) detaches every playoff row from its ESPN event (`detachedSlotPatch`, one update per round) and then runs a sync so the rows match again under the new seeds; the reply is `{ success, synced }` and the seeds card tells the commissioner to press `Check scores now` when `synced` is false
- Bowl Buster seeds (`bowl_pools.playoff_seeds`) lock once the first entry exists (`SEEDS_LOCKED_ERROR` in `lib/bowl/settings.ts`); entries open only after seeds are confirmed (`openEntriesBlockers` in `lib/bowl/entry-rules.ts`)
- Bowl Buster entry names (and the person's name) go through `normalizeEntryName` (`lib/bowl/entry-rules.ts`): whitespace collapsed, control and invisible format characters removed; the same entry name is unique per pool
- Bowl Buster sheet keeps a draft on the device (`bowl-draft:<slug>`) and a pending marker (`bowl-pending:<slug>`) for a try with no reply. The marker only warns: if a later try with that entry name comes back taken, the person is told the first try may have gone through and to check their email. It does not stop a second entry under a new name
- Bowl Buster submit honeypot: the hidden `trap` field (`components/bowl/who-fields.tsx`; a name and label no autofill or password manager fills, and each is told to skip it). A filled one gets a definite `400 { error: 'blocked' }` that the page shows as a banner: nothing saved, no email, the draft kept, and the rate limiter still counts it. Never a fake success
- Bowl Buster playoff rows ESPN hasn't filled yet (`kickoff_at` null) are named by their place in the bracket, from `placeholderSlotLabel` in `lib/bowl/bracket.ts` (`Quarterfinal · 1 seed's game`, `Semifinal · 1 and 4 seeds' side`): the bracket picker, the pick lists and the email all use it
- Bowl Buster line (`bowl_games.odds_details`, ESPN's text, display only, never used in scoring): shown under each bowl (`bowl-picks.tsx`) and under a bracket game only when the two teams on screen are that game row's two teams (`lineFor` in `lib/bowl/sheet-view.ts`), which before the lock means the four First Round games. Sync keeps the last line seen when ESPN stops sending one
- Bowl Buster status on the pool page and in lists is worked out from `entries_open` and `lock_at` (`bowlStep`), not the generic `pools.status`, which stays `open` from creation until the commissioner finishes the pool. Opening and closing entries are on the status strip; the Settings tab has the allow-edits switch and the share link is on Overview
- Bowl Buster link preview: `app/bowls/[slug]/opengraph-image.tsx` plus `generateMetadata`; token pages pass the public image
- Bowl Buster was built in four plans, all done: 1 (open entries), 2 (changes before the lock), 3 (the lock, scoring, the public leaderboard), 4 (the later playoff rounds, the end of the pool).
- Bowl Buster playoff matching: a playoff row is matched to an ESPN game by the teams that game names (`slotForEvent`), and the teams overrule a match: a game whose named teams belong to another row moves to that row on the next sync, with entries in or not, and the row it leaves is written with `detachedSlotPatch` first (its stored teams, scores and kickoff cleared). That let-go write comes first because `bowl_games` has `unique (bowl_pool_id, espn_event_id)`. No pick is touched: picks are kept by row and team
- Bowl Buster match by hand (schedule card, `slot-match-dialog.tsx`, `lib/bowl/slot-match.ts`; `slot_options`, `match_slot`, `unmatch_slot` in `POST /api/bowl/settings`): every playoff row shows its place in the bracket and `Matched to an ESPN game.` or `Not matched to an ESPN game yet...` with `Match by hand`; `Unmatch` shows only on a matched row whose game names no team (`canUnmatch`). A hand match is refused when the game names a team from another part of the bracket (`wrongSide`) or another row already has it (the unique constraint, 409), and the next sync moves it if the teams say otherwise. `match_slot` syncs straight after with the events it already fetched; an ESPN reply with no games is treated as ESPN down
- Bowl Buster `Check scores now` (`POST /api/bowl/sync`; `Load the schedule` before the first one, called Sync elsewhere in these notes) takes the pool's sync claim first (`claimBowlSync`, 15 seconds, `MANUAL_SYNC_CLAIM_TTL_MS`): 409 `SYNC_BUSY_ERROR` while another sync holds it
- Bowl Buster "over" (`poolOver`, `lib/bowl/scoring.ts`): the championship is among the counted games and every counted game is done, where done is voided, or final with both teams and both scores (`gameResult` not null). `outcome(games, entries)` names the winner or winners only then (level on points: the tiebreaker decides, closest to the title game's total; still level: co-winners). `countedScoreGames` (`lib/bowl/sync.ts`) is the one mapper from rows to the games that count, used by `isBowlPoolOver`, `finish_pool` and `getBowlData`
- Bowl Buster when over: the board shows the winner banner (`winner-banner.tsx`, copy from `winnerLines` in `board-view.ts`), the private link adds ` · Winner` to a winning entry and its stamp reads `Final`, and the public page's stamp, description (`Final standings are up.`) and preview image say Final. All of it is derived from the games, not from `pools.status`
- Bowl Buster `Finish the pool` (status strip, `finish_pool` in `POST /api/bowl/settings`): can be pressed only when the pool is over; sets `pools.status = 'completed'` (409 `NOT_OVER_ERROR` otherwise) so the pool can be archived. There is no un-finish. A finished pool gets no sync from page loads (`loadBoard`, the commissioner's page); the Sync button, void, un-void and matching still work, so a wrong final score can be corrected and the result follows the games. When the title game is done but another counted game is not, the card says `Not over yet. Still open: ...`
- Bowl Buster after each playoff round: open the schedule card and check that the next round's rows are matched, show the right teams and hold no change. ESPN had not listed the two semifinals against a bracket side on 2026-12-07 (spec §12.2), so they match by themselves only once ESPN names a team in them
- Bowl Buster lock never moves once it has passed: `entryState` checks `lock_at` first, sync leaves `lock_at` alone once it has passed (`lockPassed` in `lib/bowl/sync.ts`), and nothing can be dropped after it. Voiding the first game or ESPN moving a kickoff cannot reopen the pool or hide the board
- Bowl Buster `loadBoard` (`lib/bowl/board.ts`) is the only reader of other entries' picks. It reads no entry and no pick until the pool is locked, and `GET /api/bowl/board` answers 403 before the lock. The private-link page calls it only when the pool is locked
- Bowl Buster board payload: per entry exactly `id`, `name` (the entry name), `tiebreaker`, `picks`. Never `entrant_id`, a person's name, an email or a token, in the payload, a log line or an image. A turned-off person's entries stay on the board
- Bowl Buster board refresh (`use-board.ts`, `pollDelayMs`): every 30 seconds while a game is in play, every 5 minutes otherwise, none while the tab is hidden. In play (`gamesInPlay`, `lib/bowl/sync.ts`) means in progress, or not final with kickoff from 10 minutes ahead (`LIVE_WINDOW_BEFORE_MS`) back to 8 hours ago (`LIVE_WINDOW_AFTER_MS`). `loadBoard` syncs ESPN first only when a game is in play and the last sync is over 30 seconds old (`LIVE_SYNC_STALE_MS`), holding a 25-second claim (`claimTtlMs`), so ESPN is asked about once per 30 seconds per pool however many people watch; otherwise it starts the background refresh. A failed sync serves the stored rows
- Bowl Buster board load after the lock: the locked `200` from `GET /api/bowl/board` carries `Vercel-CDN-Cache-Control: max-age=10` (with `Cache-Control: public, max-age=0, must-revalidate`, since Vercel caches no reply marked `no-store`; 403, 404 and 500 stay `no-store` and carry no CDN header), so Vercel's CDN serves it for 10 seconds and database reads scale with time, not viewers. `loadBoard` holds a locked pool's entries and picks in memory for 5 minutes per server instance (`BOARD_ENTRIES_TTL_MS`), read and written only past its lock gate; the pool row and games are read every call. So an entry the commissioner removes after the lock can stay on the public board for up to 5 minutes
- Bowl Buster board on a phone: when more than two live-game columns would show (`stackChips`, `lib/bowl/board-view.ts`; the wide next-game column does not count), under 561px the game columns are hidden and each row carries compact chips under the entry name (`components/bowl/board/board-table.tsx`), switched by CSS only. Group heading rows span place and entry, with an empty cell under each other column hidden when that column is, so a phone never gets an extra empty column
- Bowl Buster after the lock, private link (`/bowls/<slug>/e/<token>`): each entry shows `3rd of 116 · 42 points` (`entryStandings`, `components/bowl/my-entries.tsx`), a `See the leaderboard` button goes to `/bowls/<slug>`, and `MarkMine` adds that person's entry ids to `bowl-mine:<slug>` on the device so the board marks them "yours". If `loadBoard` fails the entries still show, without standings. No edit, re-pick or add-entry control
- Bowl Buster after the lock, link preview and commissioner page: the public page's description becomes `The leaderboard is up: every entry and every pick, scored live.`, the image reads Leaderboard with the entry count (from `getSheet`, never `loadBoard`), and the Overview tab shows the top five (`top` in `getBowlData`, from `loadBoard`, so nothing before the lock)
- Bowl Buster and search engines: once picks are locked `/bowls/<slug>` is `noindex` (`generateMetadata`) and the board reply carries `X-Robots-Tag: noindex`, because entry names are often people's names; the entry sheet before the lock stays indexable (it names nobody). Token pages are always `noindex`
- Bowl Buster full sheet height (`full-sheet.tsx`, `BOX_HEIGHT`): with a mouse or trackpad (`pointer-fine`) the sheet's own scroll box ends inside the window while the page is at its top, so the sideways scrollbar is always on screen; it measures how far down the page it starts (`--sheet-top`). Touch screens keep the taller box
- Bowl Buster board page width: `PublicShell` `fluid` is 64rem and goes to the window's full width only while an element with `data-shell-wide` is inside, which the board sets only while the full sheet tab shows (`components/brand/public-shell.tsx`, `bowl-board.tsx`)
