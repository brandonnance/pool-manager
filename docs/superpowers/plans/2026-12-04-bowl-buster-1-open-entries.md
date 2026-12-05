# Bowl Buster Plan 1 — Open Entries — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** By Monday 2026-12-07 a commissioner can create a Bowl Buster pool, pull the bowl and playoff slate from ESPN, confirm seeds, open entries, and anyone with the link can submit a complete entry sheet and get it emailed back with a private link.

**Architecture:** New `bowl_*` tables with no anon/member access; all reads and writes go through server code using the service-role client, as NFL Desperation does. Game rows are pool-scoped and synced from ESPN's postseason scoreboard; the 12-team bracket is a code template driven by the pool's `playoff_seeds`. Pure modules (`bracket`, `espn`, `sync`, `entry-rules`, `emails`) hold the logic and are unit-tested; `server.ts` and route handlers are thin.

**Tech Stack:** Next.js 16 App Router, TypeScript, Tailwind v4 (project tokens), Supabase (Postgres, service-role client), Resend, vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-bowl-buster-design.md` (read it first). Visual spec: `.superpowers/mocks/bowl-buster-entry-sheet-mock.html` (open in a browser; view source for markup/CSS).

**This is plan 1 of 4.** Not in this plan (spec §7): single-game re-pick, swap/cancel/void actions, edit-until-lock, commissioner entry fixes (plan 2, Wed 12-09); leaderboard, full sheet, scoring module, lock-time board, live-game sync cadence (plan 3, Fri 12-11); playoff slot hand-assignment, eliminated display, winner + tiebreaker (plan 4).

**Deliberately narrower than the spec until plan 2:** once the first entry exists, bowls can't be added or dropped (the spec allows it, but that needs the re-pick flow). The lock-time override column exists but has no control; the lock is always the first included kickoff.

## Global Constraints

- Work on branch `bowl-buster` cut from `main`. Never push to `main` or merge without Brandon's go-ahead: a push to `main` deploys to production.
- **NFL Desperation is live mid-season and must not change.** No file under `frontend/src/lib/desperation/`, `frontend/src/components/desperation/`, `frontend/src/app/desperation/`, `frontend/src/app/api/desperation/`, or `frontend/src/lib/data/desperation.ts` is edited. Importing from them is fine; if a helper there is not exported, copy the few lines instead of exporting it. No `nd_*` table, policy, function, trigger or row is read for writing or changed. Before every commit this prints nothing:
  `git diff main --stat -- frontend/src/lib/desperation frontend/src/components/desperation frontend/src/app/desperation frontend/src/app/api/desperation frontend/src/lib/data/desperation.ts`
- **Shared files change by addition only** (`create-pool-button.tsx`, `form-schemas.ts`, `slug.ts`, `site-settings.ts`, `org-pool-card.tsx`, `pools/[id]/page.tsx`): add a `bowl_buster` case next to the existing ones; do not reorder, rename or rewrite another pool type's branch. Every pool type that was enabled before is still enabled after.
- **The Desperation check** (run it wherever a task says so): the whole test suite passes (`npm run test:run`, which includes `lib/desperation/__tests__`); then in the dev server, logged in as the super admin, the live Desperation pool's dashboard page, its public page `/desperation/<slug>` and its standings render as before with no console or server errors, and the create-pool dialog still offers NFL Desperation with its `/desperation/` slug field (open it, do not submit).
- **Deploy timing is Brandon's call.** Do not deploy during an NFL game window (Thursday night, Sunday 9 AM CT through the end of the night game, Monday night) or on Sunday morning before the noon CT pick lock.
- The dev server and tests talk to the **production** Supabase project. Use a pool named `Bowl Buster Test` for all manual checks. Never touch `bb_teams`, `nd_*`, `mm_*`, `sq_*`, `gp_*`.
- `bowl_entrants`, `bowl_entries`, `bowl_picks`, `bowl_games`: RLS enabled, **no policies**. Only `createAdminClient()` (`frontend/src/lib/supabase/admin.ts`) reads or writes them, and every caller authorizes first.
- The private link (`/bowls/<slug>/e/<token>`) is delivered by email only. No API response, page, log line, or image URL contains an entrant's token except pages already under that token's URL.
- Before the lock, nothing about any entry other than the viewer's own is returned to a browser except the pool's entry count.
- ESPN source, verbatim: `https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?seasontype=3&dates=<seasonYear>&groups=80&limit=200`. Date-range queries return HTTP 400.
- All displayed times are Central: reuse `POOL_TIMEZONE` from `frontend/src/lib/desperation/schedule.ts` and `fmtLockCT` from `frontend/src/components/desperation/format.ts`.
- UI follows `DESIGN.md`: named tokens only (`ink`, `paper`, `desk`, `rule`, `ledger`, `stamp`, `hl-*`), `components/brand/*` (`PublicShell`, `Stamp`), no nested cards, 12px text floor, 44px touch targets on phones.
- The line (`odds_details`) is display only and never affects anything else.
- On this machine prefix Node network commands with `NODE_USE_SYSTEM_CA=0` (e.g. `NODE_USE_SYSTEM_CA=0 npm run dev`); without it each Node process stalls ~30s on its first HTTPS call.
- Schema changes go through the Supabase MCP (`apply_migration`); regenerate `frontend/src/types/database.ts` with `generate_typescript_types` after each one. Keep a copy of each migration's SQL in `supabase/migrations/` (gitignored, local record).
- Raw ESPN samples for fixtures: `.superpowers/fixtures/espn-postseason-2025-final.json` (46 finished games) and `.superpowers/fixtures/espn-postseason-2026-tbd.json` (48 games, teams TBD).

## Review Focus

1. **Double submit** (double-tap, two tabs): the second call gets a clear "that entry name is taken", never a 500 and never a duplicate entry. → Task 8, Step 7.
2. **Sheet changed between page load and submit** (sync filled a team, a game was excluded): the server rejects with "the sheet changed, reload", and the browser draft survives the reload minus picks that no longer apply. → Task 7 (`stale_sheet`, `reconcileDraft` tests).
3. **ESPN down, slow, or returning junk during a sync:** existing game rows are untouched, the error is recorded and shown, pages still render. → Task 4, Step 5.
4. **Same person, different typing:** `Pat@Example.com ` and `pat@example.com` are one entrant; entry names differing only by case or spacing collide. → Task 7 (normalization tests), Task 8, Step 7.
5. **Submit at or after the lock, or after entries were closed, from a page loaded earlier:** rejected on the server. → Task 7 (`entryState` tests), Task 8, Step 7.

---

## File Structure

```
frontend/src/lib/bowl/
  bracket.ts        pure: slots, seeds, who can be picked where, validation, ESPN event → slot
  espn.ts           ESPN fetch + pure mapping of one event → MappedBowlGame, seed extraction
  sync.ts           pure: planSync(existing rows, mapped games, pool) → inserts/updates/pending/lock
  entry-rules.ts    pure: entryState, openEntriesBlockers, sheetVersion, validateSubmission, reconcileDraft
  emails.ts         pure: confirmation email template, bowlEntryUrl
  send.ts           Resend call + bookkeeping
  server.ts         admin-client functions: auth, sync, getSheet, submitEntry, getEntrantByToken
  __tests__/        bracket, espn, sync, entry-rules, emails tests + fixtures/
frontend/src/lib/data/bowl.ts                     commissioner dashboard loader
frontend/src/app/api/bowl/{sync,settings,submit,entrants}/route.ts
frontend/src/app/bowls/[slug]/page.tsx            public page (entry sheet before lock)
frontend/src/app/bowls/[slug]/opengraph-image.tsx
frontend/src/app/bowls/[slug]/e/[token]/page.tsx       my entries
frontend/src/app/bowls/[slug]/e/[token]/new/page.tsx   add another entry (prefilled)
frontend/src/components/bowl/
  bowl-content.tsx, bowl-games-card.tsx, bowl-seeds-card.tsx, bowl-settings-card.tsx, bowl-entrants-card.tsx
  entry-sheet.tsx, team-button.tsx, bowl-picks.tsx, bracket-picker.tsx, entry-progress-bar.tsx, entry-done.tsx, my-entries.tsx
Modified: lib/site-settings.ts, lib/form-schemas.ts, lib/slug.ts, components/pools/create-pool-button.tsx,
          components/pools/org-pool-card.tsx, app/(dashboard)/pools/[id]/page.tsx, types/database.ts, CLAUDE.md
```

Shared types (defined in the task that first needs them, exported from the file shown):

```ts
// bracket.ts
export type Slot = 'R1A'|'R1B'|'R1C'|'R1D'|'QFA'|'QFB'|'QFC'|'QFD'|'SFA'|'SFB'|'F'
export type Round = 'bowl'|'r1'|'qf'|'sf'|'final'
export interface TeamSnap { id: string; abbr: string; name: string; rank: number | null; logo: string | null }
export type Seeds = Record<number, TeamSnap>          // keys 1..12
export type SlotPicks = Partial<Record<Slot, string>> // slot → team id (ESPN team id)
```

---

### Task 1: Database tables

**Files:**
- Create: `supabase/migrations/20261205000000_bowl_tables.sql` (copy of what is applied)
- Modify: `frontend/src/types/database.ts` (regenerated)

**Interfaces:**
- Produces: tables `bowl_pools`, `bowl_games`, `bowl_entrants`, `bowl_entries`, `bowl_picks` exactly as below. `TeamSnap` JSON shape in `home_team`/`away_team`/`playoff_seeds` values: `{id, abbr, name, rank, logo}`.

- [ ] **Step 1: Confirm the Supabase MCP is connected** (`list_tables` returns). If not, stop and tell Brandon to reconnect it from `/mcp`.

- [ ] **Step 2: Read how `nd_pools` is protected**, to mirror it for `bowl_pools`:

```sql
select policyname, cmd, roles, qual, with_check from pg_policies where tablename = 'nd_pools';
```

- [ ] **Step 3: Apply the migration** (`apply_migration`, name `bowl_tables`):

```sql
create table public.bowl_pools (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null unique references public.pools(id) on delete cascade,
  public_slug text not null unique check (public_slug ~ '^[a-z0-9-]{3,50}$'),
  season_year int not null,
  lock_at timestamptz,
  lock_at_override boolean not null default false,
  entries_open boolean not null default false,
  allow_edits boolean not null default false,
  playoff_seeds jsonb not null default '{}'::jsonb,
  seeds_confirmed boolean not null default false,
  max_entries_per_email int not null default 10,
  last_synced_at timestamptz,
  last_sync_error text,
  sync_claimed_at timestamptz,              -- set by the request that wins the right to run a background sync
  created_at timestamptz not null default now()
);

create table public.bowl_games (
  id uuid primary key default gen_random_uuid(),
  bowl_pool_id uuid not null references public.bowl_pools(id) on delete cascade,
  espn_event_id text,                       -- null for a playoff slot not yet matched to an ESPN event
  name text not null,
  kickoff_at timestamptz,                   -- null only for an unmatched playoff slot
  kickoff_tbd boolean not null default false,
  round text not null check (round in ('bowl','r1','qf','sf','final')),
  bracket_slot text check (bracket_slot in ('R1A','R1B','R1C','R1D','QFA','QFB','QFC','QFD','SFA','SFB','F')),
  home_team jsonb, away_team jsonb,         -- TeamSnap, null while TBD
  home_score int, away_score int,
  status text not null default 'scheduled' check (status in ('scheduled','in_progress','final')),
  period int, clock text,
  odds_details text, odds_provider text,
  included boolean not null default true,
  voided boolean not null default false, void_reason text,
  reopened_at timestamptz,
  pending_change jsonb,
  last_synced_at timestamptz,
  check ((round = 'bowl') = (bracket_slot is null)),
  unique (bowl_pool_id, espn_event_id),
  unique (bowl_pool_id, bracket_slot)
);

create table public.bowl_entrants (
  id uuid primary key default gen_random_uuid(),
  bowl_pool_id uuid not null references public.bowl_pools(id) on delete cascade,
  email text not null check (email = lower(email)),
  name text not null,
  access_token text not null unique default encode(gen_random_bytes(24), 'hex'),
  active boolean not null default true,
  confirmation_sent_at timestamptz,
  confirmation_error text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  unique (bowl_pool_id, email)
);

create table public.bowl_entries (
  id uuid primary key default gen_random_uuid(),
  entrant_id uuid not null references public.bowl_entrants(id) on delete cascade,
  bowl_pool_id uuid not null references public.bowl_pools(id) on delete cascade,
  entry_name text not null,
  tiebreaker int not null check (tiebreaker between 0 and 200),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index bowl_entries_name_key on public.bowl_entries (bowl_pool_id, lower(entry_name));
create index bowl_entries_entrant_idx on public.bowl_entries (entrant_id);

create table public.bowl_picks (
  entry_id uuid not null references public.bowl_entries(id) on delete cascade,
  game_id uuid not null references public.bowl_games(id) on delete cascade,
  team_id text not null,
  primary key (entry_id, game_id)
);
create index bowl_picks_game_idx on public.bowl_picks (game_id);

alter table public.bowl_pools    enable row level security;
alter table public.bowl_games    enable row level security;
alter table public.bowl_entrants enable row level security;
alter table public.bowl_entries  enable row level security;
alter table public.bowl_picks    enable row level security;

-- bowl_pools only: the dashboard's create flow and slug check use the browser client, like nd_pools.
-- No update or delete policy: every later change goes through /api/bowl/settings, which enforces the rules.
create policy bowl_pools_select on public.bowl_pools for select to authenticated using (true);
create policy bowl_pools_insert on public.bowl_pools for insert to authenticated with check (public.is_pool_commissioner(pool_id));
```

If Step 2 shows `nd_pools` select/insert policies shaped differently (different roles or helper), match `nd_pools` for those two and note the difference in the commit message. Do not add an update or delete policy either way.

- [ ] **Step 4: Verify**

```sql
select tablename, rowsecurity from pg_tables where tablename like 'bowl\_%' order by 1;        -- 5 rows, all true
select tablename, count(*) from pg_policies where tablename like 'bowl\_%' group by 1;         -- only bowl_pools, 2
```

Run `get_advisors` (security): no new findings naming a `bowl_` table other than "RLS enabled, no policy" notices, which are intended.

- [ ] **Step 5: Regenerate types** into `frontend/src/types/database.ts`; `cd frontend && npx tsc --noEmit` passes.

- [ ] **Step 6: Commit** `git add frontend/src/types/database.ts && git commit -m "Bowl Buster: bowl_* tables and types"`

---

### Task 2: Bracket module

**Files:**
- Create: `frontend/src/lib/bowl/bracket.ts`, `frontend/src/lib/bowl/__tests__/bracket.test.ts`

**Interfaces:**
- Produces (plus the shared types above):

```ts
export const SLOTS: Slot[]  // dependency order: R1A,R1B,R1C,R1D,QFA,QFB,QFC,QFD,SFA,SFB,F
export function roundOf(slot: Slot): 'r1'|'qf'|'sf'|'final'
export function seedsComplete(seeds: Partial<Seeds>): seeds is Seeds   // 12 distinct team ids at keys 1..12
/** The two team ids that can be picked in `slot`, given earlier picks. null = not determined yet. */
export function slotTeams(slot: Slot, seeds: Seeds, picks: SlotPicks): [string | null, string | null]
/** Drop every pick that is no longer one of its slot's two teams (cascades). Returns a new object. */
export function pruneBracket(seeds: Seeds, picks: SlotPicks): SlotPicks
export function validateBracket(seeds: Seeds, picks: SlotPicks):
  { ok: true } | { ok: false; slot: Slot; reason: 'missing' | 'invalid' }   // first failing slot in SLOTS order
/** Which slot an ESPN playoff event belongs to, from its round and whichever teams are known. */
export function slotForEvent(round: 'r1'|'qf'|'sf'|'final', teamIds: string[], seeds: Partial<Seeds>): Slot | null
```

Template (spec §6.2): R1A = 8v9 → QFA vs 1; R1B = 7v10 → QFB vs 2; R1C = 6v11 → QFC vs 3; R1D = 5v12 → QFD vs 4; SFA = QFA v QFD; SFB = QFB v QFC; F = SFA v SFB. `slotTeams` order: R1 `[higher seed, lower seed]` (e.g. R1A `[seed 8, seed 9]`); QF `[bye seed, R1 pick]`; SFA `[QFA pick, QFD pick]`; SFB `[QFB pick, QFC pick]`; F `[SFA pick, SFB pick]`.
`slotForEvent`: every seed belongs to one quarter (1,8,9→A; 2,7,10→B; 3,6,11→C; 4,5,12→D). r1/qf → that quarter's slot; sf → SFA for quarters A/D, SFB for B/C; final → `'F'` always. No known teams (except final), an unseeded team, or teams pointing at different slots → `null`.

- [ ] **Step 1: Write the failing tests** using synthetic seeds `seeds[n] = { id: 't'+n, abbr: 'T'+n, name: 'Team '+n, rank: n, logo: null }`:

```ts
it('slotTeams', () => {
  expect(slotTeams('R1A', seeds, {})).toEqual(['t8', 't9'])
  expect(slotTeams('QFA', seeds, {})).toEqual(['t1', null])
  expect(slotTeams('QFA', seeds, { R1A: 't9' })).toEqual(['t1', 't9'])
  expect(slotTeams('SFA', seeds, { QFA: 't1', QFD: 't5' })).toEqual(['t1', 't5'])
  expect(slotTeams('SFB', seeds, { QFB: 't2' })).toEqual(['t2', null])
  expect(slotTeams('F', seeds, { SFA: 't1', SFB: 't2' })).toEqual(['t1', 't2'])
})
it('pruneBracket clears only picks that relied on the changed one', () => {
  const picks = { R1A: 't8', R1D: 't5', QFA: 't9', QFD: 't5', SFA: 't9' } as SlotPicks  // R1A changed from t9 to t8
  expect(pruneBracket(seeds, picks)).toEqual({ R1A: 't8', R1D: 't5', QFD: 't5' })
})
it('validateBracket', () => {
  const full: SlotPicks = { R1A:'t8', R1B:'t7', R1C:'t6', R1D:'t5', QFA:'t1', QFB:'t2', QFC:'t3', QFD:'t5', SFA:'t1', SFB:'t2', F:'t1' }
  expect(validateBracket(seeds, full)).toEqual({ ok: true })
  expect(validateBracket(seeds, { ...full, F: undefined })).toEqual({ ok: false, slot: 'F', reason: 'missing' })
  expect(validateBracket(seeds, { ...full, QFB: 't10' })).toEqual({ ok: false, slot: 'QFB', reason: 'invalid' })  // picked t7 in R1B
})
it('slotForEvent', () => {
  expect(slotForEvent('r1', ['t8', 't9'], seeds)).toBe('R1A')
  expect(slotForEvent('r1', ['t5', 't12'], seeds)).toBe('R1D')
  expect(slotForEvent('qf', ['t1'], seeds)).toBe('QFA')
  expect(slotForEvent('qf', ['t10', 't2'], seeds)).toBe('QFB')
  expect(slotForEvent('sf', ['t5', 't1'], seeds)).toBe('SFA')
  expect(slotForEvent('sf', ['t10'], seeds)).toBe('SFB')
  expect(slotForEvent('final', [], seeds)).toBe('F')
  expect(slotForEvent('qf', [], seeds)).toBeNull()
  expect(slotForEvent('qf', ['t1', 't2'], seeds)).toBeNull()
  expect(slotForEvent('r1', ['t8', 't9'], {})).toBeNull()
})
it('seedsComplete', () => {
  expect(seedsComplete(seeds)).toBe(true)
  expect(seedsComplete({ ...seeds, 12: undefined as never })).toBe(false)
  expect(seedsComplete({ ...seeds, 12: seeds[11] })).toBe(false)   // duplicate team
})
```

- [ ] **Step 2: Run** `cd frontend && npm run test:run -- src/lib/bowl/__tests__/bracket.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement `bracket.ts`** to the signatures above. No I/O, no React; it is imported by both server and client code.
- [ ] **Step 4: Run the same command** → PASS.
- [ ] **Step 5: Commit** `git commit -m "Bowl Buster: bracket template and validation"`

---

### Task 3: ESPN mapping

**Files:**
- Create: `frontend/src/lib/bowl/espn.ts`, `frontend/src/lib/bowl/__tests__/espn.test.ts`, `frontend/src/lib/bowl/__tests__/fixtures/espn-postseason-2025-final.json`, `…/espn-postseason-2026-tbd.json`

**Interfaces:**
- Consumes: `TeamSnap`, `Round`, `Seeds` from `./bracket`; `mapEspnStatus` from `@/lib/desperation/schedule`.
- Produces:

```ts
export interface MappedBowlGame {
  espn_event_id: string; name: string; round: Round
  kickoff_at: string; kickoff_tbd: boolean
  home_team: TeamSnap | null; away_team: TeamSnap | null
  home_score: number | null; away_score: number | null
  status: 'scheduled' | 'in_progress' | 'final'; canceled: boolean
  period: number | null; clock: string | null
  odds_details: string | null; odds_provider: string | null
}
export function postseasonUrl(seasonYear: number): string
export async function fetchPostseason(seasonYear: number): Promise<{ events: unknown[] }>  // 8s timeout, cache: 'no-store', throws Error(`ESPN <status> …`) when !res.ok
export function mapBowlEvent(event: unknown): MappedBowlGame | null   // null when the event has no home/away pair
export function extractSeeds(games: MappedBowlGame[]): Partial<Seeds>
```

Mapping rules:
- Headline = `competitions[0].notes[].headline` joined with `'; '`. Round: contains `First Round` → `r1`; `Quarterfinal` → `qf`; `Semifinal` → `sf`; `National Championship` → `final`; otherwise `bowl`.
- Name: bowl → the headline; qf/sf → the text after ` at the `, with a trailing ` Presented by …` removed; r1 → `First Round`; final → `National Championship`.
- A team is `null` (TBD) when `team.id` starts with `-` or `team.abbreviation === 'TBD'`. Otherwise `{ id: team.id, abbr: team.abbreviation, name: team.shortDisplayName ?? team.displayName, rank: curatedRank.current if 1..25 else null, logo: team.logo ?? null }`.
- Status through `mapEspnStatus`; `'postponed'` → `'scheduled'`; `'canceled'` → `status: 'scheduled', canceled: true`. Scores are `null` unless status is `in_progress` or `final`.
- `kickoff_at` = `new Date(event.date).toISOString()` (ESPN sends `2026-12-12T17:00Z`, without seconds). `kickoff_tbd` = `competitions[0].timeValid === false`. `odds_details` = `odds[0].details` trimmed or `null`; `odds_provider` = `odds[0].provider.name ?? null`.
- `extractSeeds`: over non-bowl games, each non-null team with `rank` 1..12 → `seeds[rank]` (first seen wins).

- [ ] **Step 1: Build the fixtures.** With a throwaway Node script (not committed), reduce each raw file in `.superpowers/fixtures/` to `{ events: [{ id, date, name, shortName, competitions: [{ date, timeValid, notes, odds, status: { period, displayClock, type: { name } }, competitors: [{ homeAway, score, winner, curatedRank, team: { id, abbreviation, displayName, shortDisplayName, logo } }] }] }] }` and write to the fixtures folder. Each result is under 80 KB.

- [ ] **Step 2: Write the failing tests**

```ts
const y25 = (fx25.events as unknown[]).map(mapBowlEvent).filter(Boolean) as MappedBowlGame[]
const y26 = (fx26.events as unknown[]).map(mapBowlEvent).filter(Boolean) as MappedBowlGame[]
const count = (gs: MappedBowlGame[], r: string) => gs.filter(g => g.round === r).length

it('url', () => expect(postseasonUrl(2026)).toBe(
  'https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?seasontype=3&dates=2026&groups=80&limit=200'))
it('2025: rounds', () => {
  expect(y25).toHaveLength(46)
  expect([count(y25,'bowl'), count(y25,'r1'), count(y25,'qf'), count(y25,'sf'), count(y25,'final')]).toEqual([35, 4, 4, 2, 1])
})
it('2025: a finished first-round game', () => {
  const g = y25.find(g => g.espn_event_id === '401779840')!
  expect(g).toMatchObject({ round: 'r1', name: 'First Round', status: 'final', home_score: 24, away_score: 34, canceled: false })
  expect(g.home_team).toMatchObject({ id: '201', abbr: 'OU', rank: 8 })
  expect(g.away_team).toMatchObject({ id: '333', abbr: 'ALA', rank: 9 })
})
it('2025: names', () => {
  expect(y25.find(g => g.espn_event_id === '401769072')!.name).toBe('Rose Bowl')
  expect(y25.find(g => g.espn_event_id === '401769075')!.name).toBe('Vrbo Fiesta Bowl')
  expect(y25.find(g => g.espn_event_id === '401769076')!.name).toBe('National Championship')
  expect(y25.find(g => g.espn_event_id === '401778319')!.name).toBe('Pop-Tarts Bowl')
})
it('2025: seeds', () => {
  const s = extractSeeds(y25)
  expect(Object.fromEntries(Object.entries(s).map(([k, t]) => [k, t!.abbr]))).toEqual(
    { 1:'IU', 2:'OSU', 3:'UGA', 4:'TTU', 5:'ORE', 6:'MISS', 7:'TA&M', 8:'OU', 9:'ALA', 10:'MIA', 11:'TULN', 12:'JMU' })
})
it('2026 before selection', () => {
  expect(y26).toHaveLength(48)
  expect(count(y26, 'bowl')).toBe(37)
  expect(extractSeeds(y26)).toEqual({})
  const hawaii = y26.find(g => g.espn_event_id === '401874416')!
  expect(hawaii.home_team).toMatchObject({ abbr: 'UNLV' }); expect(hawaii.away_team).toBeNull()
  expect(y26.find(g => g.espn_event_id === '401874320')!.kickoff_tbd).toBe(true)
  expect(y26.find(g => g.espn_event_id === '401874295')!.kickoff_tbd).toBe(false)
  expect(y26.every(g => g.home_score === null && g.status === 'scheduled')).toBe(true)
  expect([...y26].sort((a, b) => a.kickoff_at.localeCompare(b.kickoff_at))[0])
    .toMatchObject({ espn_event_id: '401874421', kickoff_at: '2026-12-12T17:00:00.000Z' })
})
it('junk input', () => { expect(mapBowlEvent({})).toBeNull(); expect(mapBowlEvent(null)).toBeNull() })
```

- [ ] **Step 3: Run** `npm run test:run -- src/lib/bowl/__tests__/espn.test.ts` → FAIL.
- [ ] **Step 4: Implement `espn.ts`** per the rules. Define the ESPN shapes it reads as local interfaces; narrow `unknown` defensively.
- [ ] **Step 5: Run** → PASS.
- [ ] **Step 6: Commit** `git commit -m "Bowl Buster: ESPN postseason mapping"`

---

### Task 4: Sync

**Files:**
- Create: `frontend/src/lib/bowl/sync.ts`, `frontend/src/lib/bowl/server.ts`, `frontend/src/app/api/bowl/sync/route.ts`, `frontend/src/lib/bowl/__tests__/sync.test.ts`, `frontend/src/lib/bowl/__tests__/helpers.ts`

**Interfaces:**
- Consumes: `MappedBowlGame`, `fetchPostseason`, `mapBowlEvent`, `extractSeeds` (Task 3); `slotForEvent`, `SLOTS`, `roundOf`, `seedsComplete` (Task 2).
- Produces:

```ts
// sync.ts
export type BowlGameRow = Database['public']['Tables']['bowl_games']['Row']
export type BowlPoolRow = Database['public']['Tables']['bowl_pools']['Row']
export type PendingChange =
  | { kind: 'team_change'; home_team: TeamSnap | null; away_team: TeamSnap | null; detected_at: string }
  | { kind: 'canceled'; detected_at: string }
export interface SyncPlan {
  inserts: Array<Database['public']['Tables']['bowl_games']['Insert']>
  updates: Array<{ id: string; patch: Database['public']['Tables']['bowl_games']['Update'] }>
  seeds: Partial<Seeds> | null     // null = leave the pool's seeds alone
  lockAt: string | null            // null = leave the pool's lock_at alone
}
export function planSync(pool: BowlPoolRow, existing: BowlGameRow[], mapped: MappedBowlGame[], now: Date): SyncPlan
export const BACKGROUND_SYNC_STALE_MS = 15 * 60_000
/** Should a public page hit refresh from ESPN in the background? Never before the commissioner's first sync. */
export function shouldLazySync(pool: Pick<BowlPoolRow, 'last_synced_at'>, now: Date): boolean

// server.ts
export type BowlCommissionerCheck =
  | { ok: true; userId: string; bowlPool: BowlPoolRow; pool: { id: string; org_id: string; name: string; status: string } }
  | { ok: false; status: number; error: string }
export async function requireBowlCommissioner(admin: Admin, bowlPoolId: string): Promise<BowlCommissionerCheck>
export async function syncBowlPool(admin: Admin, bowlPoolId: string, deps?: { fetch?: typeof fetchPostseason; now?: Date }):
  Promise<{ ok: true; games: number; pending: number } | { ok: false; error: string }>
/** Claims the sync, then runs syncBowlPool. Resolves false without calling ESPN when another request holds the claim. Never throws. */
export async function lazySyncBowlPool(admin: Admin, bowlPoolId: string, deps?: { fetch?: typeof fetchPostseason; now?: Date }): Promise<boolean>
```

`planSync` rules:
- **Bowls** (mapped `round === 'bowl'`): matched by `espn_event_id`. No row → insert with `included: true`. Row exists → update `name`, `kickoff_at`, `kickoff_tbd`, scores, `status`, `period`, `clock`, `last_synced_at`; `odds_details`/`odds_provider` only when the mapped value is non-null.
- **Team guard (bowls and playoff rows):** per side, stored `null` → mapped team: write it. Stored team → mapped team with the same `id`: write it (refreshes rank/logo). Stored team → different `id` or `null`: do **not** write either team; set `pending_change` to a `team_change` carrying both mapped teams. Mapped `canceled` → `pending_change: { kind: 'canceled' }`. A row that already has a `pending_change` keeps its `detected_at`. When nothing is pending any more (mapped teams equal stored teams and not canceled), clear `pending_change` to `null`.
- **Playoff slot rows:** if `existing` has no row with a `bracket_slot`, insert 11 rows, one per `SLOTS` entry: `round: roundOf(slot)`, `name` = `First Round` / `Quarterfinal` / `Semifinal` / `National Championship`, `espn_event_id: null`, `kickoff_at: null`.
- **Attaching playoff events:** seeds used = the pool's `playoff_seeds` when `seeds_confirmed`, else `extractSeeds(mapped)`. For each mapped non-bowl game, `slot = slotForEvent(round, known team ids, seeds)`. If a slot row already carries this `espn_event_id`, update it like a bowl. Else if `slot` is non-null and that slot's row has `espn_event_id === null`, attach (set `espn_event_id` and all synced fields). Otherwise skip the event. When slot rows are being inserted in this same plan, put the attached data directly on the inserted row.
- **`seeds`:** `extractSeeds(mapped)` when `!pool.seeds_confirmed` and it differs from `pool.playoff_seeds`; else `null`.
- **`lockAt`:** earliest `kickoff_at` over rows that will be `included`, are not `voided`, and have a non-null `kickoff_at`, after applying this plan. `null` when `pool.lock_at_override` is true, when it equals `pool.lock_at`, or when there are no such rows. Compare times as instants (`Date.parse`), never as strings: Postgres hands back `2026-12-12T17:00:00+00:00` for a value written as `…T17:00:00.000Z`. Compare seeds by team id per seed number.

`syncBowlPool`: load pool + rows → `deps.fetch(season_year)` → map → `planSync` → apply inserts, updates, pool patch (`playoff_seeds`, `lock_at`, `last_synced_at`, `last_sync_error: null`). If the fetch throws or maps to zero games: write only `bowl_pools.last_sync_error` and return `{ ok: false, error }`. It never throws.

`lazySyncBowlPool`: one conditional update is the claim: set `sync_claimed_at = now` where `id` matches and `sync_claimed_at` is null or more than 60 seconds old, returning the row. No row back → return `false`. Otherwise run `syncBowlPool` and return `true`. This keeps a burst of page hits from each calling ESPN.

`shouldLazySync`: `false` when `last_synced_at` is null; otherwise `true` when it is more than `BACKGROUND_SYNC_STALE_MS` old. (Plan 3 adds the 20-second cadence for live games.)

`requireBowlCommissioner`: same checks as `requireCommissioner` in `lib/desperation/server.ts:123`, against `bowl_pools`.

Route `POST /api/bowl/sync`, body `{ bowlPoolId: string }`: `requireBowlCommissioner` → `syncBowlPool` → `200 { success: true, games, pending }` or `502 { error }`. `export const maxDuration = 30`.

- [ ] **Step 1: Write the failing tests.** Put shared helpers in `__tests__/helpers.ts`; Tasks 6 and 7 import them: `y25`, `y26` (the mapped fixtures, as in Task 3's test); `NOW = new Date('2026-12-08T12:00:00Z')`; `pool(over)` builds a `BowlPoolRow` (`season_year: 2025`, `playoff_seeds: {}`, `seeds_confirmed: false`, `lock_at: null`, `lock_at_override: false`); `apply(plan, existing)` returns rows after the plan (inserts get ids `'new-'+i`), so later runs can be planned against them; `rows2025 = apply(planSync(pool(), [], y25, NOW), [])`; `seeds25 = extractSeeds(y25) as Seeds`; `pool25 = pool({ playoff_seeds: seeds25, seeds_confirmed: true, lock_at: '2026-12-12T17:00:00.000Z' })`.

```ts
it('first sync before selection (2026)', () => {
  const plan = planSync(pool({ season_year: 2026 }), [], y26, NOW)
  expect(plan.inserts).toHaveLength(48)                        // 37 bowls + 11 slot rows
  expect(plan.inserts.filter(r => r.bracket_slot)).toHaveLength(11)
  expect(plan.inserts.find(r => r.bracket_slot === 'F')).toMatchObject({ espn_event_id: '401874322' })
  expect(plan.inserts.filter(r => r.bracket_slot && r.bracket_slot !== 'F').every(r => r.espn_event_id == null)).toBe(true)
  expect(plan.seeds).toBeNull()                                // {} equals {}
  expect(plan.lockAt).toBe('2026-12-12T17:00:00.000Z')
})
it('first sync with a full bracket (2025) attaches every slot', () => {
  const bySlot = Object.fromEntries(planSync(pool(), [], y25, NOW).inserts.filter(r => r.bracket_slot).map(r => [r.bracket_slot, r.espn_event_id]))
  expect(bySlot).toEqual({ R1A:'401779840', R1B:'401779841', R1C:'401779842', R1D:'401779843',
    QFA:'401769072', QFB:'401769070', QFC:'401769073', QFD:'401769071', SFA:'401769074', SFB:'401769075', F:'401769076' })
})
it('second identical sync changes no teams and inserts nothing', () => {
  const first = planSync(pool(), [], y25, NOW)
  expect(first.seeds).toEqual(extractSeeds(y25)); expect(first.lockAt).not.toBeNull()
  const rows = apply(first, [])
  const again = planSync(pool({ playoff_seeds: first.seeds as never, lock_at: first.lockAt }), rows, y25, NOW)
  expect(again.inserts).toHaveLength(0)
  expect(again.updates.every(u => u.patch.pending_change == null)).toBe(true)
  expect(again.seeds).toBeNull(); expect(again.lockAt).toBeNull()   // the pool already holds both
})
it('TBD → known fills in; known → different is held as pending', () => {
  const rows = apply(planSync(pool(), [], y25, NOW), [])
  const g = rows.find(r => r.espn_event_id === '401778319')!     // Pop-Tarts: GT (away) v BYU (home)
  const tbd = rows.map(r => r.id === g.id ? { ...r, away_team: null } : r)
  expect(planSync(pool(), tbd, y25, NOW).updates.find(u => u.id === g.id)!.patch.away_team).toMatchObject({ abbr: 'GT' })
  const swapped = rows.map(r => r.id === g.id ? { ...r, away_team: { id: '999', abbr: 'XXX', name: 'Other', rank: null, logo: null } } : r)
  const u = planSync(pool(), swapped, y25, NOW).updates.find(u => u.id === g.id)!
  expect(u.patch.away_team).toBeUndefined(); expect(u.patch.home_team).toBeUndefined()
  expect(u.patch.pending_change).toMatchObject({ kind: 'team_change', away_team: { abbr: 'GT' } })
  expect(u.patch.home_score).toBe(25)                            // scores still sync
})
it('canceled is held as pending; a known line survives a sync without one', () => {
  const rows = apply(planSync(pool(), [], y25, NOW), []).map(r => ({ ...r, odds_details: 'BYU -3', odds_provider: 'DraftKings' }))
  const canceled = y25.map(g => g.espn_event_id === '401778319' ? { ...g, canceled: true } : g)
  const u = planSync(pool(), rows, canceled, NOW).updates.find(u => u.id === rows.find(r => r.espn_event_id === '401778319')!.id)!
  expect(u.patch.pending_change).toMatchObject({ kind: 'canceled' })
  expect('odds_details' in u.patch).toBe(false)
})
it('lock ignores excluded games and respects the override', () => {
  const rows = apply(planSync(pool({ season_year: 2026 }), [], y26, NOW), [])
  const dropped = rows.map(r => r.espn_event_id === '401874421' ? { ...r, included: false } : r)   // Celebration Bowl
  expect(planSync(pool({ season_year: 2026 }), dropped, y26, NOW).lockAt).toBe('2026-12-15T22:30:00.000Z')
  expect(planSync(pool({ season_year: 2026, lock_at_override: true }), dropped, y26, NOW).lockAt).toBeNull()
  expect(planSync(pool({ season_year: 2026, lock_at: '2026-12-12T17:00:00+00:00' }), rows, y26, NOW).lockAt).toBeNull()   // same instant, Postgres spelling
})
```

- [ ] **Step 2: Run** `npm run test:run -- src/lib/bowl/__tests__/sync.test.ts` → FAIL.
- [ ] **Step 3: Implement `planSync`.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Add the ESPN-failure test** (Review Focus 3), with a hand-rolled recording stub for `admin` that serves one pool row and one game row and records every `(table, operation)` written:

```ts
it('ESPN failure touches nothing but the error field', async () => {
  const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: [someRow] })
  const r = await syncBowlPool(stub as never, 'p1', { fetch: async () => { throw new Error('ESPN 503 Service Unavailable') } })
  expect(r).toEqual({ ok: false, error: 'ESPN 503 Service Unavailable' })
  expect(stub.writes).toEqual([{ table: 'bowl_pools', op: 'update', values: { last_sync_error: 'ESPN 503 Service Unavailable' } }])
})
it('an empty ESPN response is a failure, not a wipe', async () => {
  const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: [someRow] })
  const r = await syncBowlPool(stub as never, 'p1', { fetch: async () => ({ events: [] }) })
  expect(r.ok).toBe(false); expect(stub.writes.every(w => w.table === 'bowl_pools')).toBe(true)
})
it('shouldLazySync', () => {
  const at = (min: number) => new Date(Date.parse('2026-12-08T12:00:00Z') + min * 60_000)
  expect(shouldLazySync({ last_synced_at: null }, at(0))).toBe(false)                        // the commissioner runs the first sync
  expect(shouldLazySync({ last_synced_at: '2026-12-08T12:00:00+00:00' }, at(14))).toBe(false)
  expect(shouldLazySync({ last_synced_at: '2026-12-08T12:00:00+00:00' }, at(16))).toBe(true)
})
it('a request that loses the claim never calls ESPN', async () => {
  const stub = recordingAdmin({ pool: pool({ id: 'p1' }), games: [someRow], claimWins: false })   // the conditional update returns no row
  let fetched = 0
  expect(await lazySyncBowlPool(stub as never, 'p1', { fetch: async () => { fetched++; return { events: [] } } })).toBe(false)
  expect(fetched).toBe(0)
})
```

- [ ] **Step 6: Implement `requireBowlCommissioner`, `syncBowlPool`, `lazySyncBowlPool`, `shouldLazySync`, and the route.** Run the whole bowl test folder → PASS; `npx tsc --noEmit` passes.
- [ ] **Step 7: Commit** `git commit -m "Bowl Buster: ESPN sync with held team changes"`

---

### Task 5: Pool type wiring and the games card

**Files:**
- Modify: `frontend/src/lib/site-settings.ts`, `frontend/src/lib/form-schemas.ts:36,45`, `frontend/src/lib/slug.ts` (`SlugTable`), `frontend/src/components/pools/create-pool-button.tsx`, `frontend/src/components/pools/org-pool-card.tsx:37`, `frontend/src/app/(dashboard)/pools/[id]/page.tsx`
- Create: `frontend/src/lib/data/bowl.ts`, `frontend/src/components/bowl/bowl-content.tsx`, `frontend/src/components/bowl/bowl-games-card.tsx`, `frontend/src/app/api/bowl/settings/route.ts`

**Interfaces:**
- Consumes: `requireBowlCommissioner`, `syncBowlPool`, `BowlGameRow`, `BowlPoolRow`.
- Produces:

```ts
// lib/data/bowl.ts — admin client; call ONLY after the page has established the viewer is a commissioner
export interface BowlDashboardData {
  bowlPool: BowlPoolRow; games: BowlGameRow[]          // games ordered by kickoff_at nulls last
  entryCount: number
  entrants: Array<{ id: string; name: string; email: string; active: boolean; entryCount: number
                    confirmation_sent_at: string | null; confirmation_error: string | null; created_at: string }>
}
export async function getBowlData(poolId: string): Promise<BowlDashboardData | null>
```

- `POST /api/bowl/settings`, body `{ bowlPoolId, action, ... }`. This task implements `action: 'set_included'` with `{ gameId: string, included: boolean }`: commissioner only; bowl rows only (`round === 'bowl'`); **409** `{ error: "Games can't be added or dropped once entries are in." }` when the pool has any entry; after the change recompute `lock_at` (earliest included kickoff) unless `lock_at_override`. Other actions arrive in Task 6.
- Pool type: add `bowl_buster: boolean` to `PoolTypes` (`parsed.bowl_buster ?? false`; error fallback `true`), `'bowl_buster'` to the `createPoolSchema` enum and to the `usesSlug` checks, `'bowl_pools'` to `SlugTable`, label `Bowl Buster` in `org-pool-card.tsx`.
- Create flow: choosing Bowl Buster shows the slug field with prefix `/bowls/`, placeholder `bowl-buster-2026`; on create insert `pools` with `status: 'open'`, then `bowl_pools { pool_id, public_slug, season_year }` where `season_year` = current year if the month is August or later, else the previous year.
- Pool page: for `pool.type === 'bowl_buster'`, a commissioner gets `<BowlContent data={…} poolName={…} />`; a non-commissioner member gets one sheet saying the pool is managed by its commissioner with a link to `/bowls/<slug>`. Add the type label to the header ternary at line 167.
- `BowlContent`: client component, one sheet per section (no nested cards). This task renders the **Schedule** section: "Sync from ESPN" button (calls the sync route, then `router.refresh()`), last-synced time, `last_sync_error` in stamp red when set, and the games table: kickoff (Central; "time TBD" when `kickoff_tbd`), name, away/home (or "TBD"), line, an Include checkbox for bowls (disabled with a reason once entries exist), and a "Change pending" tag when `pending_change` is set. Playoff rows are listed after the bowls, by slot, without checkboxes. Above the table: "Entries lock <lock time> (first included kickoff)".

- [ ] **Step 1: Enable the type.** Inspect and update the site setting the RPC reads:

```sql
select prosrc from pg_proc where proname = 'get_enabled_pool_types';
-- then add "bowl_buster": true to the JSON value it returns (an update to the site_settings row it reads)
```

Run `select get_enabled_pool_types();` before and after: the only difference is the new `bowl_buster` key, and `nfl_desperation`, `squares` and the rest keep their values.

- [ ] **Step 2: Make the wiring changes** listed above. `npx tsc --noEmit` and `npm run lint` pass. Run **the Desperation check** from Global Constraints; this task edits every shared file.
- [ ] **Step 3: Implement `getBowlData`, the `set_included` action, `BowlContent`, `BowlGamesCard`.**
- [ ] **Step 4: Verify in the browser** (`NODE_USE_SYSTEM_CA=0 npm run dev`, log in as the super admin): create a pool named `Bowl Buster Test` with slug `bowl-buster-test`; its page shows the Schedule section; press Sync → 37 bowls and 11 playoff rows appear (or matchups, once announced); the lock line reads Sat, Dec 12, 11:00 AM CT; untick the Celebration Bowl → the lock line changes to Tue, Dec 15, 4:30 PM CT; tick it again. Check phone width: no horizontal page scroll, checkbox targets ≥44px.
- [ ] **Step 5: Commit** `git commit -m "Bowl Buster: pool type, create flow, schedule card"`

---

### Task 6: Seeds, settings, and opening entries

**Files:**
- Create: `frontend/src/lib/bowl/entry-rules.ts`, `frontend/src/lib/bowl/__tests__/entry-rules.test.ts`, `frontend/src/components/bowl/bowl-seeds-card.tsx`, `frontend/src/components/bowl/bowl-settings-card.tsx`
- Modify: `frontend/src/app/api/bowl/settings/route.ts`, `frontend/src/components/bowl/bowl-content.tsx`

**Interfaces:**
- Produces:

```ts
// entry-rules.ts
export type EntryState = 'not_open' | 'open' | 'locked'
export function entryState(pool: Pick<BowlPoolRow, 'entries_open' | 'lock_at'>, poolStatus: string, now: Date): EntryState
/** Plain-language reasons entries can't be opened yet. Empty = OK to open. */
export function openEntriesBlockers(pool: BowlPoolRow, games: BowlGameRow[], now: Date): string[]
```

- `entryState`: `locked` when `lock_at` is set and `now >= lock_at` (checked first); else `open` when `entries_open && poolStatus === 'open' && lock_at` is set; else `not_open`.
- `openEntriesBlockers`, in this order, each a full sentence:
  1. no included bowl → `Sync the schedule from ESPN first.`
  2. one per included bowl with a null side → `<game name> doesn't have both teams yet. Wait for it or drop it.`
  3. seeds not complete → `The playoff field isn't set yet (need all 12 seeds).`
  4. complete but `!seeds_confirmed` → `Confirm the 12 playoff seeds.`
  5. `lock_at` null or `now >= lock_at` → `The first game has already kicked off.`
- Settings actions (all commissioner only):
  - `set_seeds` `{ seeds: Record<'1'..'12', string /* team id */> }`: each id must be a team present on some playoff game row or in current `playoff_seeds`; 12 distinct ids; stores full `TeamSnap`s with `rank` set to the seed; sets `seeds_confirmed: false`. **409** `Seeds are locked once entries are in.` when any entry exists.
  - `confirm_seeds`: requires `seedsComplete`; **409** as above when any entry exists and seeds are already confirmed (no-op otherwise).
  - `open_entries`: recompute blockers on the server; **409** `{ error, blockers }` when non-empty; else `entries_open: true`.
  - `close_entries`: `entries_open: false`.
  - `set_allow_edits` `{ value: boolean }`: stores it (the editing flow itself is plan 2; label the control "Let people edit until the lock (arrives Wednesday)").
- **Seeds section:** twelve rows, seed number + a select of playoff teams; "Save seeds" and "Confirm seeds" buttons; read-only with a note once entries exist. While no playoff teams are known: "ESPN hasn't posted the playoff field yet."
- **Settings section:** the public link `/bowls/<slug>` with a copy button; entries status with "Open entries" / "Close entries"; when blockers exist, list them and disable Open; the allow-edits toggle; entry count.

- [ ] **Step 1: Write the failing tests** (`T = new Date('2026-12-08T12:00:00Z')`, `lock = '2026-12-12T17:00:00.000Z'`):

```ts
it('entryState', () => {
  expect(entryState({ entries_open: true, lock_at: lock }, 'open', T)).toBe('open')
  expect(entryState({ entries_open: false, lock_at: lock }, 'open', T)).toBe('not_open')
  expect(entryState({ entries_open: true, lock_at: lock }, 'draft', T)).toBe('not_open')
  expect(entryState({ entries_open: true, lock_at: null }, 'open', T)).toBe('not_open')
  expect(entryState({ entries_open: true, lock_at: lock }, 'open', new Date(lock))).toBe('locked')          // the instant of kickoff
  expect(entryState({ entries_open: false, lock_at: lock }, 'open', new Date('2026-12-13T00:00:00Z'))).toBe('locked')
})
it('openEntriesBlockers', () => {
  // rows2025 and seeds25 come from ./helpers
  const ok = pool({ playoff_seeds: seeds25 as never, seeds_confirmed: true, lock_at: lock })
  expect(openEntriesBlockers(ok, rows2025, T)).toEqual([])
  expect(openEntriesBlockers(ok, [], T)).toEqual(['Sync the schedule from ESPN first.'])
  const tbd = rows2025.map(r => r.name === 'Pop-Tarts Bowl' ? { ...r, away_team: null } : r)
  expect(openEntriesBlockers(ok, tbd, T)).toEqual(["Pop-Tarts Bowl doesn't have both teams yet. Wait for it or drop it."])
  expect(openEntriesBlockers(ok, tbd.map(r => r.name === 'Pop-Tarts Bowl' ? { ...r, included: false } : r), T)).toEqual([])
  expect(openEntriesBlockers({ ...ok, seeds_confirmed: false }, rows2025, T)).toEqual(['Confirm the 12 playoff seeds.'])
  expect(openEntriesBlockers({ ...ok, playoff_seeds: {} as never }, rows2025, T)).toEqual(["The playoff field isn't set yet (need all 12 seeds)."])
  expect(openEntriesBlockers(ok, rows2025, new Date(lock))).toEqual(['The first game has already kicked off.'])
})
```

- [ ] **Step 2: Run** `npm run test:run -- src/lib/bowl/__tests__/entry-rules.test.ts` → FAIL.
- [ ] **Step 3: Implement the two functions.** Run → PASS.
- [ ] **Step 4: Implement the settings actions and the two sections.**
- [ ] **Step 5: Verify in the browser** on `Bowl Buster Test`: before matchups exist, Open entries is disabled and lists the blockers; once the field is posted (Sunday), seeds 1–12 are prefilled, Confirm works, Open entries succeeds and the status reads "Accepting entries".
- [ ] **Step 6: Commit** `git commit -m "Bowl Buster: seeds, settings, open-entries check"`

---

### Task 7: Entry rules

**Files:**
- Modify: `frontend/src/lib/bowl/entry-rules.ts`, `frontend/src/lib/bowl/__tests__/entry-rules.test.ts`

**Interfaces:**
- Produces (used by the server, the API, and the client sheet):

```ts
export interface SheetGame {
  id: string; round: Round; slot: Slot | null; name: string
  kickoff_at: string | null; kickoff_tbd: boolean
  home: TeamSnap | null; away: TeamSnap | null; odds_details: string | null
}
export interface Sheet {
  poolName: string; slug: string; seasonYear: number; lockAt: string
  bowls: SheetGame[]            // included bowls, kickoff order
  playoff: SheetGame[]          // exactly 11, in SLOTS order
  seeds: Seeds
  entryCount: number
  version: string               // sheetVersion(...)
}
/** Throws unless the pool has 12 complete seeds and a lock time; callers check first (see getSheet). */
export function buildSheet(pool: BowlPoolRow, poolName: string, games: BowlGameRow[], entryCount: number): Sheet
export function sheetVersion(bowls: SheetGame[], seeds: Seeds): string   // stable; changes when an included bowl's id or either team id changes, or any seed's team id changes
export interface SubmissionInput {
  name: string; email: string; entryName: string; tiebreaker: number | string
  bowlPicks: Record<string, string>   // game id → team id
  bracket: SlotPicks
  version: string
  website?: string                    // honeypot; humans leave it empty
}
export interface NormalizedEntry {
  name: string; email: string; entryName: string; tiebreaker: number
  picks: Array<{ gameId: string; teamId: string }>   // every included bowl + all 11 playoff rows
}
export type SubmissionError =
  | { code: 'name' | 'email' | 'entry_name' | 'tiebreaker' | 'stale_sheet'; message: string }
  | { code: 'missing_pick' | 'invalid_pick'; message: string; gameId: string }
  | { code: 'bracket'; message: string; slot: Slot }
export function validateSubmission(input: SubmissionInput, sheet: Sheet):
  { ok: true; value: NormalizedEntry } | { ok: false; errors: SubmissionError[] }
export interface Draft { name: string; email: string; entryName: string; tiebreaker: string; bowlPicks: Record<string, string>; bracket: SlotPicks }
/** Keep what still applies to this sheet; drop picks for games or teams that are gone, then prune the bracket. */
export function reconcileDraft(draft: Partial<Draft> | null, sheet: Sheet): Draft
```

Rules for `validateSubmission`:
- `version !== sheet.version` → exactly one error: `stale_sheet`, message `The sheet changed since you opened it. Reload to see the latest games. Your picks are saved on this device.` Nothing else is checked.
- `name`: trimmed, 1–60 chars. `email`: trimmed, lower-cased, must match `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`. `entryName`: trimmed, inner whitespace runs collapsed to one space, control characters removed, 2–40 chars. `tiebreaker`: number or numeric string, integer 0–200.
- Every `sheet.bowls` game needs a pick equal to its home or away team id (`missing_pick` / `invalid_pick`). A pick for a game id not on the sheet → `invalid_pick`.
- `validateBracket(sheet.seeds, input.bracket)` failure → one `bracket` error for that slot.
- All errors are collected (except the `stale_sheet` short-circuit). On success `picks` holds the bowl picks plus one per playoff row (`gameId` = that slot's row id).

- [ ] **Step 1: Write the failing tests.** `const sheet = buildSheet(pool25, 'P', rows2025, 0)` (`pool25`, `rows2025` from `./helpers`) and a `good()` factory returning a fully valid `SubmissionInput` (first-listed team in every bowl, higher seed everywhere in the bracket).

```ts
it('buildSheet', () => {
  expect(sheet.bowls).toHaveLength(35); expect(sheet.playoff.map(g => g.slot)).toEqual(SLOTS)
  expect(buildSheet(pool25, 'P', rows2025.map(r => r.name === 'Pop-Tarts Bowl' ? { ...r, included: false } : r), 0).bowls).toHaveLength(34)
})
it('accepts and normalizes', () => {
  const r = validateSubmission({ ...good(), name: '  Pat Smith ', email: ' Pat@Example.COM ', entryName: '  Hail   Mary  Hank ', tiebreaker: '52' }, sheet)
  expect(r.ok).toBe(true)
  if (r.ok) { expect(r.value).toMatchObject({ name: 'Pat Smith', email: 'pat@example.com', entryName: 'Hail Mary Hank', tiebreaker: 52 }); expect(r.value.picks).toHaveLength(46) }
})
it('field errors', () => {
  const codes = (over: Partial<SubmissionInput>) => { const r = validateSubmission({ ...good(), ...over }, sheet); return r.ok ? [] : r.errors.map(e => e.code) }
  expect(codes({ name: '  ' })).toEqual(['name'])
  expect(codes({ email: 'pat@' })).toEqual(['email'])
  expect(codes({ entryName: 'x' })).toEqual(['entry_name'])
  expect(codes({ entryName: 'y'.repeat(41) })).toEqual(['entry_name'])
  for (const t of ['', 'abc', -1, 201, 5.5]) expect(codes({ tiebreaker: t })).toEqual(['tiebreaker'])
})
it('pick errors', () => {
  const g = sheet.bowls[3]
  const missing = good(); delete missing.bowlPicks[g.id]
  expect(validateSubmission(missing, sheet)).toMatchObject({ ok: false, errors: [{ code: 'missing_pick', gameId: g.id }] })
  expect(validateSubmission({ ...good(), bowlPicks: { ...good().bowlPicks, [g.id]: 'nope' } }, sheet)).toMatchObject({ ok: false, errors: [{ code: 'invalid_pick', gameId: g.id }] })
  expect(validateSubmission({ ...good(), bowlPicks: { ...good().bowlPicks, ghost: 'x' } }, sheet)).toMatchObject({ ok: false, errors: [{ code: 'invalid_pick', gameId: 'ghost' }] })
  expect(validateSubmission({ ...good(), bracket: { ...good().bracket, F: undefined } }, sheet)).toMatchObject({ ok: false, errors: [{ code: 'bracket', slot: 'F' }] })
})
it('a changed sheet is the only error reported', () => {
  const r = validateSubmission({ ...good(), version: 'old', name: '' }, sheet)
  expect(r).toMatchObject({ ok: false, errors: [{ code: 'stale_sheet' }] }); if (!r.ok) expect(r.errors).toHaveLength(1)
})
it('sheetVersion tracks what a pick depends on', () => {
  const swap = rows2025.map(r => r.name === 'Pop-Tarts Bowl' ? { ...r, away_team: { ...(r.away_team as TeamSnap), id: '999' } } : r)
  expect(buildSheet(pool25, 'P', swap, 0).version).not.toBe(sheet.version)
  expect(buildSheet(pool25, 'P', rows2025.map(r => ({ ...r, odds_details: 'X -1', home_score: 3 })), 9).version).toBe(sheet.version)
})
it('reconcileDraft keeps what still applies', () => {
  const g = sheet.bowls[0], h = sheet.bowls[1]
  const d = reconcileDraft({ name: 'Pat', bowlPicks: { [g.id]: g.home!.id, [h.id]: 'gone-team', ghost: 'x' }, bracket: { R1A: sheet.seeds[9].id, QFA: sheet.seeds[8].id } }, sheet)
  expect(d.bowlPicks).toEqual({ [g.id]: g.home!.id })
  expect(d.bracket).toEqual({ R1A: sheet.seeds[9].id })           // QFA pick relied on seed 8 advancing
  expect(d).toMatchObject({ name: 'Pat', email: '', entryName: '', tiebreaker: '' })
  expect(reconcileDraft(null, sheet)).toEqual({ name: '', email: '', entryName: '', tiebreaker: '', bowlPicks: {}, bracket: {} })
})
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `git commit -m "Bowl Buster: entry sheet rules and validation"`

---

### Task 8: Submitting an entry

**Files:**
- Create: `supabase/migrations/20261205010000_bowl_submit_entry.sql`, `frontend/src/app/api/bowl/submit/route.ts`
- Modify: `frontend/src/lib/bowl/server.ts`, `frontend/src/types/database.ts` (regenerated)

**Interfaces:**
- Consumes: `buildSheet`, `validateSubmission`, `entryState`, `NormalizedEntry`, `SubmissionError`.
- Produces:

```ts
// server.ts
export async function getPublicPool(admin: Admin, slug: string):
  Promise<{ bowlPool: BowlPoolRow; pool: { id: string; name: string; status: string } } | null>
/** `sheet` is null until the pool has complete seeds and a lock time; it is always present when `state` is 'open'. */
export async function getSheet(admin: Admin, slug: string):
  Promise<{ state: EntryState; bowlPool: BowlPoolRow; poolName: string; entryCount: number; sheet: Sheet | null } | null>
export type SubmitResult =
  | { ok: true; entrantId: string; entryId: string; isNewEntrant: boolean; entryName: string; emailed: boolean }   // token deliberately absent; `emailed` is false until Task 9
  | { ok: false; status: 400; errors: SubmissionError[] }
  | { ok: false; status: 404 | 409; code: 'not_found' | 'not_open' | 'locked' | 'entry_name_taken' | 'entry_cap' | 'entrant_disabled'; message: string }
export async function submitEntry(admin: Admin, slug: string, input: SubmissionInput, now?: Date): Promise<SubmitResult>
```

- Messages: `not_open` → `Entries aren't open right now.`; `locked` → `Entries are closed. The first game has kicked off.`; `entry_name_taken` → `That entry name is taken. Pick another.`; `entry_cap` → `This email has reached the limit of <n> entries.`; `entrant_disabled` → `This email can't add entries. Ask the commissioner.`
- Route `POST /api/bowl/submit`, body `{ slug, ...SubmissionInput }`: non-empty `website` → `200 { ok: true, emailed: true }` and do nothing; per-IP+slug in-memory rate limit as in `app/api/desperation/join/route.ts` (30 per hour) → 429; then `submitEntry`. Success → `200 { ok: true, entryName, emailed }` (`emailed` comes from Task 9; until then `false`). Failures → the result's status with `{ errors }` or `{ code, message }`. Unexpected → `500 { message: 'Something went wrong. Try again.' }` and a `console.error('[bowl/submit]', …)` that does not include the request body.

- [ ] **Step 1: Apply the migration** (`apply_migration`, name `bowl_submit_entry`):

```sql
create or replace function public.bowl_submit_entry(
  p_bowl_pool_id uuid, p_email text, p_name text, p_entry_name text, p_tiebreaker int, p_picks jsonb
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_pool public.bowl_pools; v_entrant public.bowl_entrants;
  v_entry_id uuid; v_new boolean := false; v_count int;
begin
  select * into v_pool from public.bowl_pools where id = p_bowl_pool_id for update;   -- serializes submits per pool
  if not found then raise exception 'not_found'; end if;
  if not v_pool.entries_open then raise exception 'not_open'; end if;
  if v_pool.lock_at is null or now() >= v_pool.lock_at then raise exception 'locked'; end if;

  select * into v_entrant from public.bowl_entrants where bowl_pool_id = p_bowl_pool_id and email = lower(p_email);
  if not found then
    insert into public.bowl_entrants (bowl_pool_id, email, name) values (p_bowl_pool_id, lower(p_email), p_name)
      returning * into v_entrant;
    v_new := true;
  elsif not v_entrant.active then raise exception 'entrant_disabled';
  end if;

  select count(*) into v_count from public.bowl_entries where entrant_id = v_entrant.id;
  if v_count >= v_pool.max_entries_per_email then raise exception 'entry_cap'; end if;

  begin
    insert into public.bowl_entries (entrant_id, bowl_pool_id, entry_name, tiebreaker)
      values (v_entrant.id, p_bowl_pool_id, p_entry_name, p_tiebreaker) returning id into v_entry_id;
  exception when unique_violation then raise exception 'entry_name_taken';
  end;

  insert into public.bowl_picks (entry_id, game_id, team_id)
    select v_entry_id, (p->>'game_id')::uuid, p->>'team_id' from jsonb_array_elements(p_picks) p;

  return jsonb_build_object('entrant_id', v_entrant.id, 'entry_id', v_entry_id, 'is_new_entrant', v_new);
end $$;

revoke all on function public.bowl_submit_entry(uuid, text, text, text, int, jsonb) from public, anon, authenticated;
grant execute on function public.bowl_submit_entry(uuid, text, text, text, int, jsonb) to service_role;
```

- [ ] **Step 2: Verify it is not callable by the public roles**

```sql
select has_function_privilege('anon', 'public.bowl_submit_entry(uuid,text,text,text,int,jsonb)', 'execute'),
       has_function_privilege('authenticated', 'public.bowl_submit_entry(uuid,text,text,text,int,jsonb)', 'execute');  -- f, f
```

- [ ] **Step 3: Regenerate types.**
- [ ] **Step 4: Implement `getPublicPool`, `getSheet`, `submitEntry`.** `submitEntry`: `getSheet` → `entryState` (`not_open` / `locked` → 409) → `validateSubmission` (→ 400) → `admin.rpc('bowl_submit_entry', …)` → map a raised message (`error.message` contains the code) to the matching 409/404 result. Read games fresh on every call; never trust the client's team list.
- [ ] **Step 5: Implement the route.**
- [ ] **Step 6: `npx tsc --noEmit` and the bowl test folder pass.**
- [ ] **Step 7: Verify the database rules** (Review Focus 1, 4, 5) on the test pool. Run each statement as its **own** `execute_sql` call: a raised exception comes back as that call's error text, and notices are not returned. `<pool>` is the test pool's `bowl_pools.id`; `<picks>` is a JSON array of two `{"game_id","team_id"}` objects using two of its game ids. Note the pool's current `entries_open`, `lock_at` and `max_entries_per_email` first.

| # | Statement | Expected |
|---|---|---|
| 1 | `update bowl_pools set entries_open = true, lock_at = now() + interval '1 day', max_entries_per_email = 2 where id = '<pool>'` | 1 row |
| 2 | `select bowl_submit_entry('<pool>', 'Pat@Example.com', 'Pat', 'Hail Mary Hank', 52, '<picks>') ->> 'is_new_entrant'` | `true` |
| 3 | `select bowl_submit_entry('<pool>', 'pat@example.com', 'Pat', 'hail mary hank', 52, '<picks>')` | error `entry_name_taken` |
| 4 | `select bowl_submit_entry('<pool>', 'pat@example.com', 'Pat', 'Second Entry', 40, '<picks>') ->> 'is_new_entrant'` | `false` |
| 5 | `select count(*) from bowl_entrants where bowl_pool_id = '<pool>' and email = 'pat@example.com'` | `1` |
| 6 | `select bowl_submit_entry('<pool>', 'pat@example.com', 'Pat', 'Third Entry', 40, '<picks>')` | error `entry_cap` |
| 7 | `update bowl_pools set lock_at = now() where id = '<pool>'`, then `select bowl_submit_entry('<pool>', 'new@example.com', 'New', 'Late Entry', 40, '<picks>')` | error `locked` |
| 8 | `update bowl_pools set lock_at = now() + interval '1 day', entries_open = false where id = '<pool>'`, then `select bowl_submit_entry('<pool>', 'new@example.com', 'New', 'Closed Entry', 40, '<picks>')` | error `not_open` |
| 9 | `select count(*) from bowl_entrants where bowl_pool_id = '<pool>' and email = 'new@example.com'` | `0` (a refused submit leaves no entrant behind) |
| 10 | `delete from bowl_entrants where bowl_pool_id = '<pool>' and email = 'pat@example.com'`, then restore the three pool settings noted at the start | entries and picks gone with it |

- [ ] **Step 8: Commit** `git commit -m "Bowl Buster: atomic entry submission"`

---

### Task 9: Confirmation email and the entrants card

**Files:**
- Create: `frontend/src/lib/bowl/emails.ts`, `frontend/src/lib/bowl/send.ts`, `frontend/src/lib/bowl/__tests__/emails.test.ts`, `frontend/src/app/api/bowl/entrants/route.ts`, `frontend/src/components/bowl/bowl-entrants-card.tsx`
- Modify: `frontend/src/lib/bowl/server.ts` (`submitEntry` sets `emailed`), `frontend/src/app/api/bowl/submit/route.ts`, `frontend/src/components/bowl/bowl-content.tsx`

**Interfaces:**
- Produces:

```ts
// emails.ts (pure)
export function bowlEntryUrl(slug: string, token: string): string      // `${appUrl()}/bowls/${slug}/e/${token}`, appUrl from lib/desperation/emails
export interface ConfirmationEmailInput {
  poolName: string; entryName: string; url: string; lockAt: string; tiebreaker: number
  picks: Array<{ game: string; team: string }>      // sheet order: bowls, then the bracket by round
  champion: string
}
export function confirmationEmail(input: ConfirmationEmailInput): { subject: string; html: string }
// send.ts
/** Loads the entrant's email and token itself (no caller handles the token), sends, then stamps confirmation_sent_at
 *  (clearing confirmation_error) or stores confirmation_error. Never throws. */
export async function sendConfirmation(admin: Admin, entrantId: string, input: Omit<ConfirmationEmailInput, 'url'>, slug: string): Promise<boolean>
```

- Subject: `Your Bowl Buster entry: <entryName>`. Body uses the same shell look as `lib/desperation/emails.ts`: import its exported `FROM` and `appUrl`, and write `shell`, `esc` and `button` again in `lib/bowl/emails.ts` (they are private there and about 25 lines; copying is deliberate so no Desperation file changes): entry name, a button to the private link ("See your entries"), the lock time in Central, champion and tiebreaker, then the full pick list as a two-column table. One sentence states the link is private and shows every entry under this email.
- `submitEntry` calls `sendConfirmation` after a successful RPC and the route returns its boolean as `emailed`.
- `POST /api/bowl/entrants`, body `{ bowlPoolId, action: 'resend', entrantId }`: commissioner only; refuses with **429** if `confirmation_sent_at` is under 60 seconds old; re-sends the confirmation for that entrant's most recent entry; returns `{ success, emailed }`.
- **Entries section** in `BowlContent`: total entries; a table of entrants (name, email, entries, "Email sent <time>" or a stamp-red "Email not sent" with the stored error on hover/tap) with a Resend button per row; a filter "Email not sent only". Fixing an email, removing an entry, and disabling an entrant arrive in plan 2: say so in one muted line.

- [ ] **Step 1: Write the failing tests**

```ts
const base = { poolName: 'Bowl Buster 2026', entryName: 'Hail Mary Hank', url: 'https://x.test/bowls/b/e/abc', lockAt: '2026-12-12T17:00:00.000Z',
  tiebreaker: 52, champion: 'Indiana', picks: [{ game: 'Pop-Tarts Bowl', team: 'BYU' }, { game: 'National Championship', team: 'Indiana' }] }
it('subject and contents', () => {
  const { subject, html } = confirmationEmail(base)
  expect(subject).toBe('Your Bowl Buster entry: Hail Mary Hank')
  for (const s of ['https://x.test/bowls/b/e/abc', 'Pop-Tarts Bowl', 'BYU', 'Indiana', '52', 'Dec 12', '11:00 AM']) expect(html).toContain(s)
})
it('escapes what people type', () => {
  const { subject, html } = confirmationEmail({ ...base, entryName: '<script>alert(1)</script>', poolName: 'A & B "Bowl"' })
  expect(html).not.toContain('<script>alert(1)</script>'); expect(html).toContain('&lt;script&gt;')
  expect(html).toContain('A &amp; B &quot;Bowl&quot;')
  expect(subject).toBe('Your Bowl Buster entry: <script>alert(1)</script>')    // subjects are plain text
})
it('url', () => expect(bowlEntryUrl('my-pool', 'a'.repeat(48))).toMatch(/\/bowls\/my-pool\/e\/a{48}$/))
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement `emails.ts`.** **Step 4: Run** → PASS.
- [ ] **Step 5: Implement `send.ts`, wire `submitEntry`, the entrants route and card.**
- [ ] **Step 6: Verify with a real inbox** (Resend silently rejects `example.com`): with entries open on the test pool, POST a valid submission with `curl` to `http://localhost:3000/api/bowl/submit` using one of Brandon's own addresses → `emailed: true`, the email arrives, the entrant row shows "Email sent". Temporarily set `RESEND_API_KEY=invalid` in the shell and submit again → `emailed: false`, the entry exists, the row shows "Email not sent"; restore the key and press Resend → it flips to sent.
- [ ] **Step 7: Commit** `git commit -m "Bowl Buster: confirmation email with unsent handling"`

---

### Task 10: The entry sheet (bowls, progress, draft)

**Files:**
- Create: `frontend/src/app/bowls/[slug]/page.tsx`, `frontend/src/components/bowl/entry-sheet.tsx`, `team-button.tsx`, `bowl-picks.tsx`, `entry-progress-bar.tsx`

**Interfaces:**
- Consumes: `getSheet`, `Sheet`, `SheetGame`, `Draft`, `reconcileDraft`, `shouldLazySync`, `lazySyncBowlPool`.
- Produces:

```tsx
// entry-sheet.tsx ('use client')
export function EntrySheet(props: { sheet: Sheet; initial?: Partial<Draft>; draftKey?: string; lockLabel: string }): JSX.Element
// team-button.tsx
export function TeamButton(props: { team: TeamSnap | null; tag?: string; selected: boolean; placeholder?: string; onPick?: () => void }): JSX.Element
```

Behavior (match the mock; it is the visual spec):
- `page.tsx` (`dynamic = 'force-dynamic'`): `getSheet(admin, slug)`; missing → `notFound()`. Wrapped in `PublicShell` with kicker `Bowl Buster · <seasonYear> season`, title = pool name, `width` wide enough for the desktop bracket.
  - `not_open` → one sheet: "Entries aren't open yet. Check back soon."
  - `locked` → one sheet: "Entries are closed." plus `<count> entries are in. The leaderboard goes up here shortly.` (plan 3 replaces this state.)
  - `open` → subtitle `Entries close at the first kickoff: <lock, Central>. Pick every game to submit.`, a line `<n> entries in so far`, then `<EntrySheet>`.
  - Keeping matchups, times and lines current while entries are open: when `shouldLazySync(bowlPool, new Date())`, schedule `lazySyncBowlPool` with `after()` from `next/server`, so it runs once the response has been sent. Never await it in the render; this visitor sees the last synced data and the next one sees the refresh.
- `EntrySheet` state is a `Draft`. On mount: `reconcileDraft(JSON.parse(localStorage[draftKey ?? 'bowl-draft:'+slug]), sheet)`, overlaid with `initial` when given. This plan passes only a name and email as `initial`; plan 2 passes a whole existing entry (spec §6.5: the form loads an existing entry), so do not assume `initial` is partial. Every change writes the draft back (wrap storage in try/catch; a blocked storage must not break the form).
- "Who's this for?" sheet: name, email, entry name (visible labels, 44px inputs, 16px text), a hidden honeypot input named `website`, and the "How scoring works" disclosure with the three rules worded as in the mock.
- "The bowls" sheet: games grouped under day headings (Central), each with name, kickoff time (or "time TBD"), the line when present as `Line: <odds_details>` in muted text, and two `TeamButton`s (away left, home right; rank shown as `#n` when present). An unpicked game shows "pick one" in stamp red next to its name. Tapping the selected team again clears it. Two columns of games from 700px.
- Sticky bottom bar: `<picked> of <total> picked`, a sub-line (`<n> to go` / `still need: …` / `ready to submit`) plus "saved on this device", a ledger meter, and one button: "Next unpicked" (scrolls the first unpicked game or empty field into view) until everything is complete, then "Submit entry". Total = bowls + 11.
- This task leaves the playoff section as a heading with "Bracket goes here" and does not wire Submit; Task 11 does both.

- [ ] **Step 1: Implement the page and components.** `npx tsc --noEmit`, `npm run lint` pass.
- [ ] **Step 2: Verify in the browser** at `http://localhost:3000/bowls/bowl-buster-test` with entries open (phone 375px and desktop): layout matches the mock's first two sheets and bottom bar; picks persist across a reload; no horizontal page scroll at 375px; all team buttons ≥44px tall; closing entries from the dashboard and reloading shows the not-open message; a missing slug 404s. If matchups are not announced yet, verify against a second test pool synced with `season_year` 2025.
- [ ] **Step 3: Commit** `git commit -m "Bowl Buster: entry sheet (bowls, progress, saved draft)"`

---

### Task 11: Bracket picker, submit, and the done screen

**Files:**
- Create: `frontend/src/components/bowl/bracket-picker.tsx`, `frontend/src/components/bowl/entry-done.tsx`
- Modify: `frontend/src/components/bowl/entry-sheet.tsx`

**Interfaces:**
- Consumes: `slotTeams`, `pruneBracket`, `SLOTS`, `roundOf` (Task 2); `POST /api/bowl/submit` (Tasks 8–9).
- Produces:

```tsx
export function BracketPicker(props: { seeds: Seeds; playoff: SheetGame[]; picks: SlotPicks; onChange: (next: SlotPicks) => void }): JSX.Element
export function EntryDone(props: { entryName: string; email: string; emailed: boolean; champion: string; tiebreaker: number
  lockLabel: string; picks: Array<{ game: string; team: string }>; onAnother: () => void }): JSX.Element
```

Behavior:
- Rounds in display order — Round 1: R1A, R1D, R1B, R1C; Quarterfinals: QFA, QFD, QFB, QFC; Semifinals: SFA, SFB; Championship: F — so paired games sit next to each other. Stacked sections under 900px; a four-column grid from 900px with each column's games vertically distributed.
- Each game: a label (`<bowl name> · <day, Central>` when the slot row has a kickoff, else the round name) and two `TeamButton`s tagged with the seed. An undetermined side is a disabled dashed button reading "Your Round 1 pick" / "Your quarterfinal pick" / "Your semifinal pick".
- Picking: set the slot, then `pruneBracket` — only later picks that relied on the old team clear. Tapping the selected team clears it (and prunes).
- Below the bracket: "Your champion" in display type with the yellow swipe highlight (or "Not picked yet"), then the tiebreaker input (`inputmode="numeric"`) with the help text `Total points scored by both teams in the championship game.`
- Submit: POST the draft plus `version` and `slug`. While pending, the button reads "Submitting…" and is disabled. Results:
  - `200` → clear the draft's picks, entry name and tiebreaker in storage (keep name and email), show `EntryDone`.
  - `400` → show each error at its field or game and scroll to the first.
  - `409 entry_name_taken` → error on the entry-name field. Other `409`/`404` → the message in a banner above the bar.
  - `stale_sheet` (inside a 400) → banner with the message and a "Reload" button; the draft is untouched.
  - network failure or 5xx → "Couldn't submit. Check your connection and try again."; the draft is untouched.
- `EntryDone`: the "Entry in" `Stamp`, entry name, then either `A copy of these picks and a private link are on the way to <email>. The link shows all of your entries.` or, when `emailed` is false, `Your entry is saved, but the confirmation email didn't go out. The commissioner can re-send it.`; `Everyone's picks stay hidden until entries close on <lock>.`; champion and tiebreaker; "Add another entry" (returns to a fresh sheet with name and email kept); the full pick list.

- [ ] **Step 1: Implement.** `npx tsc --noEmit`, `npm run lint` pass.
- [ ] **Step 2: Verify in the browser** (phone and desktop): fill the bracket; change a Round 1 pick and confirm only dependent later picks clear; the bar reaches `46 of 46` (or bowls + 11) and names missing fields; submit with a real inbox → done screen and email; press "Add another entry", reuse the same entry name → inline "taken" error; from the dashboard exclude nothing but press Sync so a team fills in or change seeds on a throwaway pool, then submit a previously loaded sheet → the reload banner appears and after reload the picks that still apply are intact; double-click Submit quickly → exactly one entry is created.
- [ ] **Step 3: Commit** `git commit -m "Bowl Buster: bracket picker, submit, done screen"`

---

### Task 12: My entries and link previews

**Files:**
- Create: `frontend/src/app/bowls/[slug]/e/[token]/page.tsx`, `frontend/src/app/bowls/[slug]/e/[token]/new/page.tsx`, `frontend/src/components/bowl/my-entries.tsx`, `frontend/src/app/bowls/[slug]/opengraph-image.tsx`
- Modify: `frontend/src/lib/bowl/server.ts`, `frontend/src/app/bowls/[slug]/page.tsx` (`generateMetadata`)

**Interfaces:**
- Produces:

```ts
export interface EntrantView {
  entrant: { id: string; name: string; email: string }
  state: EntryState; sheet: Sheet | null
  entries: Array<{ id: string; entryName: string; tiebreaker: number; submittedAt: string
                   picks: Array<{ game: string; team: string; round: Round }>; champion: string }>
}
/** null for a malformed token, an unknown token, a disabled entrant, or a token from a different pool than `slug`. */
export async function getEntrantByToken(admin: Admin, slug: string, token: string): Promise<EntrantView | null>
```

- Token format check `/^[a-f0-9]{48}$/` before any query. Stamp `last_seen_at` at most once per 10 minutes, as `getEntryByToken` does in Desperation.
- `e/[token]/page.tsx`: `notFound()` on null. Shows "Entries for <name>" and, per entry, name, champion, tiebreaker, and the pick list (collapsed by default on phones). While `state === 'open'`: an "Add another entry" button linking to `./new` and the line `Entries close <lock>.` When `locked`: `Entries are closed.` (plan 3 adds the leaderboard link).
- `e/[token]/new/page.tsx`: same token check; `state !== 'open'` → redirect to the entries page; else renders `<EntrySheet sheet initial={{ name, email }} />`. The name and email fields are prefilled but still editable; the server treats the email as the identity.
- Link previews: `generateMetadata` on the public page uses `shareMetadata({ title: <pool name>, description: 'Pick every bowl and fill out the playoff bracket. Margin of victory scores.', shareDescription: 'Pick every bowl. Fill out the bracket.' })`. `opengraph-image.tsx` renders `renderShareCard({ kicker: 'Bowl Buster · <season> season', title: <pool name>, subtitle: 'Pick every bowl. Fill out the bracket.', tag: 'Open to join' when state is open, stamp: 'Locked' when locked, detail: 'Entries close <lock, Central>' when open, motif: 'bracket' })`; unknown slug → `BRAND_CARD`. Both token pages set `robots: { index: false }` and pass `image: '/bowls/<slug>/opengraph-image'` to `shareMetadata` (a token never appears in an image URL).

- [ ] **Step 1: Implement.** `npx tsc --noEmit`, `npm run lint`, the bowl test folder pass.
- [ ] **Step 2: Verify:** open the link from the confirmation email → both entries from Task 11 are listed; "Add another entry" opens a prefilled sheet and a third entry appears after submit; change one character of the token → 404; use a valid token under a different pool's slug → 404; `curl -s http://localhost:3000/bowls/bowl-buster-test | grep -o 'og:[a-z:]*" content="[^"]*"'` shows the title, description and an image URL under `/bowls/bowl-buster-test/opengraph-image`; the image renders at that URL; the token page's `og:image` contains no token.
- [ ] **Step 3: Commit** `git commit -m "Bowl Buster: my-entries page and link previews"`

---

### Task 13: Full run-through and project notes

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update `CLAUDE.md`:** add a "Bowl Buster (`bowl_*`)" table list (five tables, one line each, noting no anon/member access and that the legacy `bb_*` tables are unused); add `lib/bowl/server.ts`, `lib/bowl/bracket.ts`, `lib/bowl/sync.ts`, `lib/bowl/entry-rules.ts`, `app/bowls/[slug]/page.tsx`, `components/bowl/entry-sheet.tsx` to Key Files; add Notes lines for: token link is the credential and is emailed only; nothing about other entries before the lock; sync never applies a team change or cancellation by itself (`pending_change`); seeds lock once the first entry exists; replace the stale "Bowl Buster" sections that describe the removed implementation with a pointer to the spec and plans.
- [ ] **Step 2: Whole-suite check:** `cd frontend && npm run test:run && npx tsc --noEmit && npm run lint && NODE_USE_SYSTEM_CA=0 npm run build` all pass. Run **the Desperation check** from Global Constraints one last time, and confirm `git diff main --stat` lists no Desperation path and no `nd_` migration.
- [ ] **Step 3: Run-through on `Bowl Buster Test` after Sunday's announcement:** Sync shows every bowl with both teams and lines on most games; seeds 1–12 match the official bracket; confirm seeds; open entries; from a phone-width browser submit one entry start to finish without the "fill random" shortcut; email arrives; link works. Record anything ESPN presents differently from the spec's §8 assumptions (bye teams on quarterfinal events, `curatedRank` vs seed) in a short note at the bottom of the spec.
- [ ] **Step 4: Clean up test data:** delete the entrants created during checks (`delete from bowl_entrants where bowl_pool_id = <test pool>` cascades entries and picks). Leave the test pool itself for plans 2–4.
- [ ] **Step 5: Commit** `git commit -m "Bowl Buster: document the new pool type"`, then stop and report to Brandon for the go-ahead to merge and deploy.
