# Bowl Buster Plan 2 — Changes Before the Lock — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Until the first kickoff, a pool can absorb change: a game whose teams change (or that is added late) reopens for a single pick on every affected entry, people can edit a whole entry when the commissioner allows it, and the commissioner can confirm ESPN's held changes, drop or void a game, fix a person's name or email, remove an entry, disable a person, see who owes a pick and email them.

**Architecture:** "This entry owes a pick" is never stored. It is derived everywhere from one rule: a pick counts only while its team is one of the game's two current teams. Game changes therefore need no cross-table transaction: they patch the game row and delete the picks that stopped counting as cleanup. Every write a player makes through the private link goes through one new database function, `bowl_save_entry_picks`, which takes the pool's row lock (as `bowl_submit_entry` does) and re-checks the lock time, the owner and the teams. Decisions live in pure planner modules that return `{ ok: false, status, error } | { ok: true, … }` (the pattern in `lib/bowl/settings.ts`); routes stay thin.

**Tech Stack:** Next.js 16 App Router, TypeScript, Tailwind v4 (project tokens), Supabase (Postgres, service-role client), Resend (single sends through the SDK already in use), vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-bowl-buster-design.md` (read it first): rules 7–11 and 14, §6.4, §6.5, §6.8, and the Wed 12-09 row of §7.

**This is plan 2 of 4.** Plan 1 (open entries) is built on this branch. Not in this plan: leaderboard, full sheet, scoring, lock-time board, live sync cadence, a control for the lock-time override (plan 3); playoff slot hand-assignment, eliminated display, winner + tiebreaker (plan 4).

**Decided here, where the spec is silent or this plan differs from it** (the designer's calls; each is surfaced to Brandon with the plan):

1. **Notice emails are sent by a button, not by the swap itself.** Spec rule 8 says affected entrants are emailed. Here the swap only flags them; the commissioner then presses `Email them (N)`. Reason: Resend is on the free plan, about 100 emails a day shared with NFL Desperation, and one swap can touch 75 people. The count is on screen before anything is sent.
2. **No typing in a replacement team by hand.** ESPN is the only source of teams (a made-up team id would be fought by the next sync). "By hand" means: drop a game, void a game, or press Sync and confirm what ESPN now lists.
3. **Editing and re-picking run until the lock even while entries are closed.** Closing entries stops new entries only.
4. **Removing a person's last entry removes the person.** If they enter again from the public sheet they get a new link.
5. **Fixing an email makes a new private link and emails it to the new address; the old link stops working.** A wrong address means the old link may have gone to a stranger.
6. **Disabled means: the private link stops working and that email can't add entries. The person's entries stay in the pool.** Whether a disabled person shows on the leaderboard is plan 3's call.
7. **An edit in progress is not kept on the device.** Reloading the edit page starts again from the saved entry.
8. **Plan 1's narrowing is lifted.** Before the lock a bowl can be dropped at any time, and added when both its teams are known, with entries in or not. Adding one with entries in means every entry owes a pick for it.

## Global Constraints

- Work on branch `bowl-buster`. Never push, merge, or touch `main` without Brandon's go-ahead: a push to `main` deploys to production.
- **NFL Desperation is live mid-season and must not change.** No file under `frontend/src/lib/desperation/`, `frontend/src/components/desperation/`, `frontend/src/app/desperation/`, `frontend/src/app/api/desperation/`, or `frontend/src/lib/data/desperation.ts` is edited. Importing from them is fine; if a helper there is not exported, copy the few lines instead of exporting it. No `nd_*` table, policy, function, trigger or row is read for writing or changed. Before every commit this prints nothing:
  `git diff main --stat -- frontend/src/lib/desperation frontend/src/components/desperation frontend/src/app/desperation frontend/src/app/api/desperation frontend/src/lib/data/desperation.ts`
- **Shared files change by addition only** (`create-pool-button.tsx`, `form-schemas.ts`, `slug.ts`, `site-settings.ts`, `org-pool-card.tsx`, `pools/[id]/page.tsx`). This plan should not need to touch any of them.
- **The Desperation check** (Task 9): the whole test suite passes (`npm run test:run`, which includes `lib/desperation/__tests__`); then in the dev server, logged in as the super admin, the live Desperation pool's dashboard page, its public page `/desperation/<slug>` and its standings render as before with no console or server errors.
- **Deploy timing is Brandon's call.** Never during an NFL game window (Thursday night, Sunday 9 AM CT through the end of the night game, Monday night) or on Sunday morning before the noon CT pick lock.
- The dev server and tests talk to the **production** Supabase project. Never touch `bb_teams`, `nd_*`, `mm_*`, `sq_*`, `gp_*`. Manual checks that need no entries use the pool `Bowl Buster Test`; checks that need entries use `Bowl Buster Replay 2025` (116 made-up entries, slug `bowl-buster-replay`).
- **Subagents never run SQL, never handle credentials, never read or print `.env.local` or `.mcp.json`, and never start or stop the dev server.** Every database change and every SQL setup step in this plan is marked "Controller" and is done by the controller through the Supabase MCP.
- `bowl_entrants`, `bowl_entries`, `bowl_picks`, `bowl_games`: RLS enabled, **no policies**. Only `createAdminClient()` reads or writes them, and every caller authorizes first (`requireBowlCommissioner` for commissioner routes, the entrant token for the private link).
- The private link (`/bowls/<slug>/e/<token>`) is delivered by email only. No API response, log line or image URL contains an entrant's token; a page already under that token's URL may carry it (including in the body of a request that page sends). Token pages are `noindex` with `referrer: 'no-referrer'`.
- Before the lock, nothing about any entry other than the viewer's own is returned to a browser except the pool's entry count. The commissioner's cards may show people, their entry names and how many picks each owes; never anyone's picks.
- **One rule for whether a pick counts:** its `team_id` is one of the game's two current teams, and the game is an included, non-voided bowl (playoff picks are checked against the seeds, which are locked once entries exist). Every reader uses `missingPicks` / `owedPicks` from this plan; none re-derives it.
- **Every new email counts against the shared free quota.** This plan adds exactly two senders: the notice the commissioner sends by button, and the confirmation re-sent after an email fix. Nothing else sends.
- All displayed times are Central: `POOL_TIMEZONE`, `fmtLockLabel` (`lib/bowl/format.ts`).
- UI follows `DESIGN.md`: named tokens only (`ink`, `paper`, `desk`, `rule`, `ledger`, `stamp`, `hl-*`), `components/brand/*`, no nested cards, no colored side borders, 12px text floor, 44px touch targets on phones. Every commissioner screen works at 375px wide with no sideways-scrolling table hiding a control (rows stack under `md`, as the `bowl-*-card.tsx` files already do).
- On this machine prefix Node network commands with `NODE_USE_SYSTEM_CA=0`.
- From `frontend/`: `npx vitest run <file>` while working, `npm run test:run` once before a task's last commit, `npx tsc --noEmit`, `npx eslint <changed files>` (the whole-repo lint has 19 old errors in golf / march-madness / squares files; lint only what you changed). Output pristine.
- Commit messages end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. **The commissioner confirms a change that is no longer the one on screen** (ESPN changed it again, a second press, two commissioners): the confirm carries what was shown; anything else is refused with "This changed again" or "Nothing is waiting on this game", and no pick is deleted. → Task 5, Step 1 (`planConfirmChange` tests) and Step 5 (route tests).
2. **A re-pick used to change a pick that still stands while editing is off** (a crafted request naming a game the entry already has a good pick for, a playoff game, or a game not on the sheet): refused by `validateRepick`, and again inside the database function. → Task 1, Step 1; the Controller check in the database section; Task 2, Step 1.
3. **A save from a page opened earlier**: at or after the lock, after the teams changed again, with someone else's entry id, or through a disabled person's link: refused, nothing written; with entries merely closed (lock not reached) it is accepted. → Task 2, Step 1.
4. **An email fix that collides** (`Pat@Example.com ` vs an existing `pat@example.com`, or the person's own unchanged address): a clear refusal or a no-op; no new link, no email, nothing half-changed. → Task 7, Step 1 and Step 3.
5. **The notice button pressed twice, or for more people than one request can reach**: nobody is emailed twice for the same reopened game, the remainder is reported and picked up by the next press, and a daily-limit refusal from Resend stops the run with a plain message. → Task 8, Step 1 and Step 5.

---

## File Structure

```
frontend/src/lib/bowl/
  entry-rules.ts     + beforeLock, missingPicks, normalizeEmail, validateRepick            (Task 1)
  entry-save.ts      new: saveEntry (token → validate → bowl_save_entry_picks)             (Task 2)
  server.ts          EntrantView gains beforeLock, allowEdits, saved picks, needsPick      (Task 2)
  game-actions.ts    new, pure: planConfirmChange, planVoid, planUnvoid                    (Task 5)
  settings.ts        includeChange replaces includeLockReason; planSetIncluded new rule    (Task 5)
  sync.ts            dropped / voided rows never get a pending change; detachedSlotPatch   (Tasks 5, 9)
  entrant-admin.ts   new, pure: planEntrantUpdate                                          (Task 7)
  repick.ts          new, pure: reopenedGameIds, owedPicks, noticeTargets                  (Task 8)
  emails.ts          + repickNoticeEmail                                                   (Task 8)
  send.ts            + newAccessToken (Task 7), sendRepickNotice (Task 8)
frontend/src/lib/data/bowl.ts                         + each person's entries (Task 7), owed picks (Task 8)
frontend/src/app/api/bowl/entry/route.ts              new: the private link's save route (Task 2)
frontend/src/app/api/bowl/settings/route.ts           + confirm_change, void_game, unvoid_game; set_included rule (Task 5); set_seeds re-match (Task 9)
frontend/src/app/api/bowl/entrants/route.ts           + update_entrant, remove_entry, set_active (Task 7), notify_repick (Task 8)
frontend/src/app/bowls/[slug]/e/[token]/page.tsx                    owes-a-pick line (Task 3)
frontend/src/app/bowls/[slug]/e/[token]/edit/[entryId]/page.tsx     new (Task 4)
frontend/src/components/bowl/
  repick-form.tsx (new, Task 3), my-entries.tsx (Tasks 3, 4), entry-sheet.tsx, use-draft.ts,
  who-fields.tsx, entry-progress-bar.tsx (Task 4), bowl-games-card.tsx (Task 6),
  entrant-manage-dialog.tsx (new, Task 7), bowl-entrants-card.tsx (Tasks 7, 8), bowl-settings-card.tsx (Task 4)
Also: types/database.ts (Controller, before Task 1), CLAUDE.md (Task 9)
```

---

## Controller: database change (before Task 1)

Not a subagent task. Apply with the Supabase MCP `apply_migration`, name `bowl_repick`; save the same SQL to `supabase/migrations/20261206000000_bowl_repick.sql` with a first line saying when it was applied and a last line saying how to undo it; then `generate_typescript_types` into `frontend/src/types/database.ts` and commit that file. Additive only: two nullable columns and one function callable by the service role only.

```sql
alter table public.bowl_entrants
  add column repick_notice_sent_at timestamptz,
  add column repick_notice_error text;

create or replace function public.bowl_save_entry_picks(
  p_entry_id uuid, p_entrant_id uuid, p_replace boolean, p_entry_name text, p_tiebreaker int, p_picks jsonb
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_entry public.bowl_entries; v_pool public.bowl_pools; v_active boolean;
begin
  select * into v_entry from public.bowl_entries where id = p_entry_id and entrant_id = p_entrant_id;
  if not found then raise exception 'not_found'; end if;
  select * into v_pool from public.bowl_pools where id = v_entry.bowl_pool_id for update;   -- serializes with submits
  if v_pool.lock_at is null or now() >= v_pool.lock_at then raise exception 'locked'; end if;
  select active into v_active from public.bowl_entrants where id = p_entrant_id;
  if not coalesce(v_active, false) then raise exception 'entrant_disabled'; end if;
  if p_replace and not v_pool.allow_edits then raise exception 'edits_off'; end if;
  if jsonb_typeof(p_picks) <> 'array' or jsonb_array_length(p_picks) = 0 then raise exception 'stale_sheet'; end if;

  -- Every pick names a game of this pool. A bowl pick names an included, live game and one of its two
  -- teams as they are right now. A playoff pick is only accepted in a full replace (the app checked it
  -- against the seeds, which can't change once entries exist).
  if exists (
    select 1 from jsonb_array_elements(p_picks) p
    left join public.bowl_games g on g.id = (p->>'game_id')::uuid and g.bowl_pool_id = v_entry.bowl_pool_id
    where g.id is null
       or (g.round = 'bowl' and (not g.included or g.voided
           or not coalesce(p->>'team_id' in (g.home_team->>'id', g.away_team->>'id'), false)))
       or (g.round <> 'bowl' and not p_replace)
  ) then raise exception 'stale_sheet'; end if;

  if p_replace then
    begin
      update public.bowl_entries set entry_name = p_entry_name, tiebreaker = p_tiebreaker, updated_at = now()
        where id = p_entry_id;
    exception when unique_violation then raise exception 'entry_name_taken';
    end;
    delete from public.bowl_picks where entry_id = p_entry_id;
    insert into public.bowl_picks (entry_id, game_id, team_id)
      select p_entry_id, (p->>'game_id')::uuid, p->>'team_id' from jsonb_array_elements(p_picks) p;
  else
    -- A re-pick fills a hole. It never changes a pick that still counts.
    if exists (
      select 1 from jsonb_array_elements(p_picks) p
      join public.bowl_picks k on k.entry_id = p_entry_id and k.game_id = (p->>'game_id')::uuid
      join public.bowl_games g on g.id = k.game_id
      where coalesce(k.team_id in (g.home_team->>'id', g.away_team->>'id'), false)
    ) then raise exception 'not_needed'; end if;
    insert into public.bowl_picks (entry_id, game_id, team_id)
      select p_entry_id, (p->>'game_id')::uuid, p->>'team_id' from jsonb_array_elements(p_picks) p
      on conflict (entry_id, game_id) do update set team_id = excluded.team_id;
    update public.bowl_entries set updated_at = now() where id = p_entry_id;
  end if;
  return jsonb_build_object('entry_id', p_entry_id);
end $$;

revoke all on function public.bowl_save_entry_picks(uuid, uuid, boolean, text, int, jsonb) from public, anon, authenticated;
grant execute on function public.bowl_save_entry_picks(uuid, uuid, boolean, text, int, jsonb) to service_role;
```

**Controller check** (one `execute_sql` per case, each wrapped `begin; … rollback;` so nothing is kept, on the replay pool, using the demo person "Pat Sample" and one of that person's entries): the function raises `not_found` for another person's entry id; `not_needed` for a re-pick on a game the entry already has a good pick for; `stale_sheet` for a team that is not in the game, for a playoff game in a re-pick, and for an empty list; `edits_off` for a replace while `allow_edits` is false; `locked` with `lock_at` set to the past inside the transaction; `entry_name_taken` for a replace using another entry's name in different case. After deleting one of the entry's bowl picks inside the transaction, a re-pick for that game succeeds and the row is back. Record the results in the ledger. Then `get_advisors` (security): no new finding for the function.

---

### Task 1: The rules for changing picks

**Files:**
- Modify: `frontend/src/lib/bowl/entry-rules.ts`
- Test: `frontend/src/lib/bowl/__tests__/entry-rules.test.ts`

**Interfaces:**
- Consumes: `Sheet`, `SheetGame`, `SubmissionError`, `BowlPoolRow` (already in the file).
- Produces:
  - `beforeLock(pool: Pick<BowlPoolRow, 'lock_at'>, poolStatus: string, now: Date): boolean`: true when `poolStatus === 'open'`, a lock time exists and `now` is before it. `entries_open` plays no part.
  - `missingPicks(sheet: Sheet, bowlPicks: Record<string, string>): SheetGame[]`: the sheet's bowls, in sheet order, that have both teams and for which `bowlPicks[game.id]` is neither team's id.
  - `normalizeEmail(raw: unknown): string | null`: the trimmed, lower-cased address, or null when it is not a string, is longer than 254 characters, has a control character, or fails the existing `EMAIL_RE`. `validateSubmission` uses it; its behavior does not change.
  - `validateRepick(input: unknown, sheet: Sheet, saved: Record<string, string>): { ok: true; picks: Array<{ gameId: string; teamId: string }> } | { ok: false; errors: SubmissionError[] }` where `input` should be `{ picks: Record<string, string>; version: string }`.

- [ ] **Step 1: Write the failing tests** (build sheets with the helpers already in `__tests__/helpers.ts`)

```ts
describe('beforeLock', () => {
  it('is true before the lock even with entries closed', () =>
    expect(beforeLock({ lock_at: '2026-12-20T18:00:00Z' }, 'open', new Date('2026-12-20T17:59:59Z'))).toBe(true))
  it('is false at the lock instant, with no lock time, and when the pool is not open', () => {
    expect(beforeLock({ lock_at: '2026-12-20T18:00:00Z' }, 'open', new Date('2026-12-20T18:00:00Z'))).toBe(false)
    expect(beforeLock({ lock_at: null }, 'open', new Date())).toBe(false)
    expect(beforeLock({ lock_at: '2026-12-20T18:00:00Z' }, 'completed', new Date('2026-12-01T00:00:00Z'))).toBe(false)
  })
})

describe('missingPicks', () => {
  // sheet: bowls g1 (teams 10 v 20), g2 (30 v 40), g3 (50 v 60), in that order
  it('lists nothing for a complete entry', () =>
    expect(missingPicks(sheet, { g1: '10', g2: '40', g3: '50' })).toEqual([]))
  it('lists a game with no pick and a game whose pick is on a team that left, in sheet order', () =>
    expect(missingPicks(sheet, { g1: '99', g3: '50' }).map(g => g.id)).toEqual(['g1', 'g2']))
  it('ignores a pick for a game that is not on the sheet', () =>
    expect(missingPicks(sheet, { g1: '10', g2: '40', g3: '50', gone: '1' })).toEqual([]))
})

describe('normalizeEmail', () => {
  it('trims and lower-cases', () => expect(normalizeEmail('  Pat@Example.COM ')).toBe('pat@example.com'))
  it('rejects junk', () => {
    for (const bad of ['', 'pat', 'pat@x', 'a b@x.co', 'pat@x.co\n', 'x'.repeat(250) + '@x.co', 42, null]) {
      expect(normalizeEmail(bad)).toBeNull()
    }
  })
})

describe('validateRepick', () => {
  const saved = { g1: '99', g3: '50' }            // owes g1 (team left) and g2 (no pick)
  it('accepts a pick for a game the entry owes', () =>
    expect(validateRepick({ picks: { g1: '20' }, version: sheet.version }, sheet, saved))
      .toEqual({ ok: true, picks: [{ gameId: 'g1', teamId: '20' }] }))
  it('accepts several at once', () =>
    expect(validateRepick({ picks: { g1: '10', g2: '30' }, version: sheet.version }, sheet, saved))
      .toMatchObject({ ok: true, picks: [{ gameId: 'g1', teamId: '10' }, { gameId: 'g2', teamId: '30' }] }))
  it('refuses a game that already has a good pick', () =>
    expect(validateRepick({ picks: { g3: '60' }, version: sheet.version }, sheet, saved))
      .toMatchObject({ ok: false, errors: [{ code: 'invalid_pick', gameId: 'g3', message: 'That game already has your pick.' }] }))
  it('refuses a team that is not in the game, a playoff game, and an unknown game', () => {
    for (const picks of [{ g1: '30' }, { [sheet.playoff[0].id]: sheet.seeds[8].id }, { nope: '10' }]) {
      expect(validateRepick({ picks, version: sheet.version }, sheet, saved)).toMatchObject({ ok: false })
    }
  })
  it('refuses an empty or malformed request', () => {
    for (const input of [{ picks: {}, version: sheet.version }, { version: sheet.version }, null, 'x', { picks: { g1: 20 }, version: sheet.version }]) {
      expect(validateRepick(input, sheet, saved)).toMatchObject({ ok: false })
    }
  })
  it('reports a stale sheet before anything else, in the words validateSubmission uses', () => {
    const r = validateRepick({ picks: { g3: '60' }, version: 'old' }, sheet, saved)
    expect(r).toMatchObject({ ok: false, errors: [{ code: 'stale_sheet' }] })
  })
})
```

- [ ] **Step 2: Run them and see them fail** — `npx vitest run src/lib/bowl/__tests__/entry-rules.test.ts` → the four `describe` blocks fail (names not exported).

- [ ] **Step 3: Implement the four functions in `entry-rules.ts`.** `validateRepick` checks the version first (same message constant as `validateSubmission`: lift it to a shared constant), then each requested game against `missingPicks(sheet, saved)`. Error codes reuse `SubmissionError`: `invalid_pick` with `gameId` for a game that is not owed or a wrong team; a request with no picks at all (or one that is not an object) returns one `invalid_pick` error with `gameId: ''` and the message `Nothing to save.` Refactor `validateSubmission` to call `normalizeEmail`.

- [ ] **Step 4: Run the file's tests** → all pass, including every test that was there before.

- [ ] **Step 5: Commit** — `Bowl Buster: the rules for re-picking a game`.

---

### Task 2: Saving through the private link

**Files:**
- Create: `frontend/src/lib/bowl/entry-save.ts`, `frontend/src/app/api/bowl/entry/route.ts`
- Modify: `frontend/src/lib/bowl/server.ts` (`EntrantView`, `entrantEntries`, `getEntrantByToken`)
- Test: `frontend/src/lib/bowl/__tests__/entry-save.test.ts` (new), `frontend/src/lib/bowl/__tests__/entrant.test.ts`, `frontend/src/app/api/bowl/__tests__/entry-route.test.ts` (new)

**Interfaces:**
- Consumes: Task 1's four functions; `validateSubmission`; `getSheet`, `isEntrantToken`, `errorMessage`, `Admin` (`server.ts`); `normalizeSubmitSlug`; `createRateLimiter`; the function `bowl_save_entry_picks` (Controller section).
- Produces:

```ts
// server.ts
export interface EntrantView {
  entrant: { id: string; name: string; email: string }
  poolName: string; seasonYear: number
  state: EntryState
  /** Before the lock, with the pool open: a re-pick can be saved, and a whole edit when allowEdits. */
  beforeLock: boolean
  allowEdits: boolean
  /** The sheet whenever it can be built and beforeLock is true (also while entries are closed); else null. */
  sheet: Sheet | null
  entries: Array<{
    id: string; entryName: string; tiebreaker: number; submittedAt: string
    picks: LabelledPick[]; champion: string
    saved: { bowlPicks: Record<string, string>; bracket: SlotPicks }   // as stored, split by kind
    needsPick: SheetGame[]                                             // missingPicks(); [] when beforeLock is false
  }>
}
export function entrantEntries(entries: SavedEntryRow[], picks: SavedPickRow[], sheet: Sheet | null, beforeLock: boolean): EntrantView['entries']

// entry-save.ts
export type SaveErrorCode = 'not_found' | 'locked' | 'edits_off' | 'not_needed' | 'entry_name_taken'
export type SaveResult =
  | { ok: true; entryId: string }
  | { ok: false; status: 400; errors: SubmissionError[] }
  | { ok: false; status: 404 | 409; code: SaveErrorCode; message: string }
export function saveRefusal(code: SaveErrorCode): Extract<SaveResult, { code: SaveErrorCode }>
export function mapSaveError(message: string): SaveResult | null        // a raised function message → a result; null = a real failure
export async function saveEntry(admin: Admin, slug: string, token: string, body: unknown, now?: Date): Promise<SaveResult>
```

- Request to `POST /api/bowl/entry`: `{ slug, token, entryId, action: 'repick', picks, version }` or `{ slug, token, entryId, action: 'edit', entryName, tiebreaker, bowlPicks, bracket, version }`.
- Replies, in the submit route's shapes so `readSubmitResponse` reads them unchanged: `200 { ok: true }`; `400 { errors }`; `404 | 409 { code, message }`; `429 { message }`; `500 { message }`.
- Exact messages: `not_found` → 404 `Entry not found.`; `locked` → 409 `Picks are locked. The first game has kicked off.`; `edits_off` → 409 `Changing picks isn't turned on for this pool.`; `not_needed` → 409 `That game already has your pick.`; `entry_name_taken` → 409 `That entry name is taken. Pick another.` A raised `entrant_disabled` maps to the `not_found` refusal (a disabled link reads as missing everywhere). A raised `stale_sheet` maps to `{ ok: false, status: 400, errors: [{ code: 'stale_sheet', message: <the shared stale message> }] }`.

`saveEntry`, in order: `getEntrantByToken` (null → `not_found`); `!view.beforeLock || !view.sheet` → `locked`; the entry with `entryId` among `view.entries` (missing → `not_found`); then by action. `repick`: `validateRepick(body, view.sheet, entry.saved.bowlPicks)`, then the function with `p_replace: false` and the entry's own stored name and tiebreaker. `edit`: `!view.allowEdits` → `edits_off`; `validateSubmission` with `name` and `email` taken from `view.entrant` (never from the request) and the rest from the body, then the function with `p_replace: true` and the normalized name, tiebreaker and picks. Any other action → the `not_found` refusal. The picks sent to the database always come from the validator's output, never from the request.

- [ ] **Step 1: Write the failing tests.** In `entry-save.test.ts`, with the fake admin client pattern from `__tests__/submit.test.ts` (it records the `rpc` call). One test per line:
  - a re-pick for an owed game calls `bowl_save_entry_picks` once with `{ p_entry_id, p_entrant_id, p_replace: false, p_picks: [{ game_id: 'g1', team_id: '20' }] }` and returns `{ ok: true, entryId }`;
  - with `entries_open: false` and the lock an hour away, the same re-pick is accepted;
  - at the lock instant: `locked`, and `rpc` is never called;
  - an `entryId` that belongs to another person in the same pool: `not_found`, `rpc` never called;
  - a malformed token, an unknown token, a disabled person's token, a token from another pool: `not_found`;
  - an edit with `allow_edits: false`: `edits_off`, `rpc` never called;
  - an edit with `allow_edits: true` sends `p_replace: true`, the normalized entry name, the tiebreaker as a number and one pick per bowl plus one per playoff slot; a `name` or `email` in the request body is ignored (the call succeeds with a body whose `email` is `'not an email'`);
  - an edit missing one bowl pick: `status: 400` with a `missing_pick` error for that game;
  - a request whose `version` is old: `status: 400`, `errors[0].code === 'stale_sheet'`;
  - the function raising each of `not_found`, `locked`, `entrant_disabled`, `edits_off`, `not_needed`, `stale_sheet`, `entry_name_taken` gives the result named above; raising anything else makes `saveEntry` throw.
  In `entrant.test.ts`: `entrantEntries` returns `saved` split into `bowlPicks` and `bracket`; `needsPick` lists the game whose saved pick is on a team that left and is `[]` when `beforeLock` is false; `getEntrantByToken` returns a non-null `sheet` with `entries_open: false` before the lock and `null` after it.
  In `entry-route.test.ts` (pattern: `submit/__tests__`): each `SaveResult` becomes the reply above; each reply fed to `readSubmitResponse` gives `done`, `invalid`, `stale`, `taken` or `refused` as fits; the 121st call in an hour from one IP for one slug is `429`; no reply body and no `console.error` argument contains the token.

- [ ] **Step 2: Run them and see them fail.**

- [ ] **Step 3: Implement.** `server.ts`: `getEntrantByToken` computes `beforeLock(found.bowlPool, <pool status>, now)` (`getSheet` already has the status: return it from there as `poolStatus`), sets `sheet` to `found.sheet` when `beforeLock`, else null, and `allowEdits` from `found.bowlPool.allow_edits`. `entry-save.ts` as described. The route: body parsing and slug normalizing as the submit route; limiter `createRateLimiter(120, 60 * 60 * 1000)` keyed `${ip}:${slug}` with the IP read the way the submit route reads it; the catch block logs the error only. Update the two existing callers of `entrantEntries` / `EntrantView` so `tsc` is clean (`e/[token]/page.tsx` and `new/page.tsx` keep their `state === 'open'` checks).

- [ ] **Step 4: Run** `npx vitest run src/lib/bowl src/app/api/bowl` and `npx tsc --noEmit` → pass.

- [ ] **Step 5: Commit** — `Bowl Buster: save a re-pick or an edit through the private link`.

---

### Task 3: Re-pick on the private page

**Files:**
- Create: `frontend/src/components/bowl/repick-form.tsx`
- Modify: `frontend/src/components/bowl/my-entries.tsx`, `frontend/src/app/bowls/[slug]/e/[token]/page.tsx`
- Test: `frontend/src/components/bowl/__tests__/my-entries.test.tsx`

**Interfaces:**
- Consumes: `EntrantView` (Task 2); `POST /api/bowl/entry` with `action: 'repick'` (Task 2); `BowlPicks` (`bowl-picks.tsx`), `readSubmitResponse` (`submit-view.ts`), `fmtLockLabel`.
- Produces:
  - `MyEntries(props: { entries: EntrantView['entries']; slug: string; token: string; version: string; lockLabel: string; beforeLock: boolean; allowEdits: boolean })` (`version` is `sheet?.version ?? ''`, `lockLabel` is `''` when there is no sheet). `allowEdits` is used in Task 4; accept it now.
  - `RepickForm(props: { slug: string; token: string; entryId: string; version: string; games: SheetGame[]; lockLabel: string })`.

What the person sees. On an entry that owes picks, above its pick list: a `Stamp` reading `Needs a pick`, the line `This entry has no pick for {1 game | N games}. Pick before {lockLabel}.`, the owed games as the entry sheet shows a bowl (reuse `BowlPicks`; nothing pre-selected), and a `Save pick` / `Save picks` button that is disabled until at least one game is picked. On success the page data is refreshed (`router.refresh()`) and the block disappears for the games saved. A stale-sheet reply shows its message with a `Reload` button (`router.refresh()`); any other refusal shows its message; no reply within `SUBMIT_TIMEOUT_MS` shows `SUBMIT_FAILED_MESSAGE`. One request per press. In the page's top section, when any entry owes a pick: `{k} of your entries need a pick` (`1 of your entries needs a pick`) as a link to the first such entry. After the lock, or when nothing is owed, none of this renders.

- [ ] **Step 1: Write the failing tests** in `my-entries.test.tsx` (fetch mocked, `next/navigation` mocked as the entry sheet's tests do):
  - an entry with `needsPick: [g]` and `beforeLock: true` renders the text `Needs a pick`, `This entry has no pick for 1 game.` and both teams of `g` as buttons; an entry with `needsPick: []` renders none of that;
  - with `beforeLock: false` nothing is rendered even if `needsPick` is non-empty;
  - `Save pick` is disabled until a team is pressed; pressing it posts once to `/api/bowl/entry` with `{ slug, token, entryId, action: 'repick', picks: { [g.id]: teamId }, version }`, and a second press while the first is in flight sends nothing;
  - a `200 { ok: true }` reply calls `router.refresh`;
  - a `400` stale-sheet reply shows the message and a `Reload` button; a `409 { code: 'not_needed', message }` reply shows `That game already has your pick.`

- [ ] **Step 2: Run and see them fail.**

- [ ] **Step 3: Implement** `RepickForm`, the block in `SavedEntry`, and the page's line and new props. Phone first: the two team buttons are the entry sheet's (44px), the save button is full width under `md`.

- [ ] **Step 4: Run** the component tests and `npx tsc --noEmit` → pass.

- [ ] **Step 5: Commit** — `Bowl Buster: re-pick a reopened game from the private page`.

---

### Task 4: Edit an entry until the lock

**Files:**
- Create: `frontend/src/app/bowls/[slug]/e/[token]/edit/[entryId]/page.tsx`
- Modify: `frontend/src/components/bowl/entry-sheet.tsx`, `use-draft.ts`, `who-fields.tsx`, `entry-progress-bar.tsx`, `my-entries.tsx`, `bowl-settings-card.tsx`; `frontend/src/lib/bowl/submit-view.ts`
- Test: `frontend/src/components/bowl/__tests__/entry-sheet.test.tsx`, `my-entries.test.tsx`, `commissioner-cards.test.tsx`; `frontend/src/lib/bowl/__tests__/submit-view.test.ts`

**Interfaces:**
- Consumes: `EntrantView` and `POST /api/bowl/entry` with `action: 'edit'` (Task 2).
- Produces:
  - `EntrySheetProps.edit?: { entryId: string; token: string }`. When set the sheet is in edit mode.
  - `useDraft(sheet, initial, storageKey, persist = true)`: with `persist` false it neither reads nor writes storage and reports `saved: true`.
  - `EntryProgressBar` prop `submitLabel?: { idle: string; busy: string }` (default `Submit entry` / `Submitting…`).
  - `WhoFields` prop `lockedWho?: { name: string }`: shows `Entry for {name}` as text in place of the name and email inputs and renders no trap field.
  - `editBody(draft: Draft, sheet: Sheet, edit: { entryId: string; token: string }): Record<string, unknown>` in `submit-view.ts`: `{ slug, token, entryId, action: 'edit', entryName, tiebreaker, bowlPicks, bracket, version }`, with no `name`, `email` or `trap`.

Edit mode, exactly: the draft starts from `initial` and is not kept on the device (decision 7); name and email are not editable; the button reads `Save changes` / `Saving…`; the request goes to `/api/bowl/entry` with `editBody`; no pending marker is read or written; on `done` the browser goes to `entriesHref` and refreshes (no done screen); every other outcome is handled as the sheet already handles it (`invalid`, `taken`, `stale` with Reload, `refused`, `failed`).

The page: 404 for a bad slug or a token `getEntrantByToken` rejects; redirect to `/bowls/<slug>/e/<token>` unless `view.beforeLock && view.allowEdits && view.sheet` and the entry id is one of the person's entries; metadata as the sibling pages (`noindex`, `no-referrer`, the pool's public image, title `Edit your entry`). `initial` is `{ name, email, entryName, tiebreaker: String(tiebreaker), bowlPicks: saved.bowlPicks, bracket: saved.bracket }`: `reconcileDraft` already drops a saved pick on a team that left, so an entry that owes a pick opens with that game unpicked. Subtitle: `Changes are saved when you press Save changes. Picks lock {lockLabel}.`

My entries: when `beforeLock && allowEdits`, each entry gets an outline button `Edit picks` linking to its edit page. Settings card: the switch label becomes `Let people change their picks until the lock`, with the help line `Off: an entry is final once submitted. A game whose teams change can always be re-picked.` (the words "arrives Wednesday" go).

- [ ] **Step 1: Write the failing tests.**
  - `submit-view.test.ts`: `editBody` returns exactly the nine keys above and none of `name`, `email`, `trap`.
  - `entry-sheet.test.tsx`: with `edit` set, there is no input labelled Name or Email and no trap field, the text `Entry for Pat Sample` is shown, the button reads `Save changes`; pressing it posts to `/api/bowl/entry` (not the submit URL) with `action: 'edit'`; `localStorage.setItem` is never called and `bowl-pending:<slug>` is never written; a `200 { ok: true }` reply calls `router.push(entriesHref)`; a `409 { code: 'entry_name_taken' }` reply puts the message on the entry-name field. One existing public-sheet test is re-run unchanged to show the default mode still posts to the submit URL and still writes the draft.
  - `my-entries.test.tsx`: `Edit picks` links to `/bowls/<slug>/e/<token>/edit/<entryId>` when `beforeLock && allowEdits`, and is absent when either is false.
  - `commissioner-cards.test.tsx`: the settings card shows the new label and no text containing `Wednesday`.

- [ ] **Step 2: Run and see them fail.**

- [ ] **Step 3: Implement.** Keep `EntrySheet` one component: the mode decides the request (URL, body), the marker calls and the `done` handling; everything else is shared.

- [ ] **Step 4: Run** `npx vitest run src/components/bowl src/lib/bowl/__tests__/submit-view.test.ts` and `npx tsc --noEmit` → pass.

- [ ] **Step 5: Commit** — `Bowl Buster: edit an entry until the lock when the pool allows it`.

---

### Task 5: Game changes with entries in (rules and routes)

**Files:**
- Create: `frontend/src/lib/bowl/game-actions.ts`
- Modify: `frontend/src/lib/bowl/settings.ts`, `frontend/src/lib/bowl/sync.ts`, `frontend/src/app/api/bowl/settings/route.ts`, `frontend/src/components/bowl/bowl-games-card.tsx` (only the import that stops compiling; the card itself is Task 6)
- Test: `frontend/src/lib/bowl/__tests__/game-actions.test.ts` (new), `settings.test.ts`, `sync.test.ts`, `frontend/src/app/api/bowl/__tests__/commissioner-routes.test.ts`

**Interfaces:**
- Consumes: `BowlGameRow`, `BowlPoolRow`, `PendingChange`, `asTeam`, `earliestIncludedKickoff` (`sync.ts`); `requireBowlCommissioner`, `entryCountOrSome`.
- Produces:

```ts
// settings.ts  (includeLockReason, ENTRIES_LOCKED_ERROR and ENTRIES_OPEN_ERROR are removed)
export const GAMES_LOCKED_ERROR = 'The pool is locked. Void the game instead.'
export const KICKED_OFF_ERROR = 'That game has already kicked off.'
export const NO_TEAMS_ERROR = "That game doesn't have both teams yet."
export type IncludeChange =
  | { allowed: false; reason: string }
  | { allowed: true; reopens: boolean; clearsPicks: boolean }   // reopens: every entry will owe a pick; clearsPicks: the game's picks are deleted
export function includeChange(args: {
  pool: Pick<BowlPoolRow, 'entries_open' | 'lock_at'>
  game: Pick<BowlGameRow, 'round' | 'home_team' | 'away_team' | 'kickoff_at'>
  included: boolean; entryCount: number; now: Date
}): IncludeChange
export type SetIncludedPlan =
  | { ok: false; status: number; error: string }
  | { ok: true; lockAt: string | null | undefined; reopens: boolean; clearsPicks: boolean }
export function planSetIncluded(args: { pool: Pick<BowlPoolRow, 'lock_at' | 'lock_at_override' | 'entries_open'>; games: BowlGameRow[]; gameId: string; included: boolean; entryCount: number; now: Date }): SetIncludedPlan

// game-actions.ts
export const NOTHING_PENDING_ERROR = 'Nothing is waiting on this game.'
export const CHANGED_AGAIN_ERROR = 'This changed again. Look at it and confirm again.'
export const TEAMS_NOT_KNOWN_ERROR = "ESPN hasn't named both teams yet. Wait for them, or drop the game."
export const PLAYOFF_CANCEL_ERROR = "A playoff game can't be dropped."
export const VOID_BEFORE_LOCK_ERROR = 'Before the lock, drop the game instead.'
export const VOID_REASON_ERROR = 'Say why in 3 to 120 characters.'
export const VOID_REASON_TEAMS = 'Teams changed after the lock'
export const VOID_REASON_CANCELED = 'Canceled'
/** What the commissioner was looking at when they pressed confirm. */
export type SeenChange = { kind: 'team_change'; home: string | null; away: string | null } | { kind: 'canceled' }
export const seenOf = (p: PendingChange): SeenChange          // the card builds what it sends with this
export type GameActionPlan =
  | { ok: false; status: number; error: string }
  | { ok: true
      patch: Database['public']['Tables']['bowl_games']['Update']
      clearPicks: 'none' | 'all' | { teamIds: string[] }     // which of this game's picks to delete
      clearFirst: boolean                                    // true: delete the picks, then patch the row; false: patch, then delete
      lockAt: string | null | undefined }                    // as planSetIncluded: undefined = leave lock_at alone
export function planConfirmChange(args: { pool: Pick<BowlPoolRow, 'lock_at' | 'lock_at_override'>; games: BowlGameRow[]; gameId: string; seen: unknown; now: Date }): GameActionPlan
export function planVoid(args: { pool: Pick<BowlPoolRow, 'lock_at'>; games: BowlGameRow[]; gameId: string; reason: unknown; now: Date }): GameActionPlan
export function planUnvoid(args: { pool: Pick<BowlPoolRow, 'lock_at'>; games: BowlGameRow[]; gameId: string; now: Date }): GameActionPlan
```

"Locked" in every planner here means `pool.lock_at` exists and `now` is at or past it.

`includeChange`, in order: not a bowl row → `Only bowl games can be included or dropped`; locked → `GAMES_LOCKED_ERROR`; adding a game whose kickoff is at or before `now` → `KICKED_OFF_ERROR`; adding a game without both teams while entries are open or any entry exists → `NO_TEAMS_ERROR`; otherwise allowed, with `reopens = included && entryCount > 0` and `clearsPicks = !included && entryCount > 0`. `planSetIncluded` finds the row (404 `Game not found`), applies `includeChange`, and computes `lockAt` as it does today.

`planConfirmChange` outcomes (404 `Game not found`; no `pending_change` → 409 `NOTHING_PENDING_ERROR`; `seen` not equal to `seenOf(pending)` → 409 `CHANGED_AGAIN_ERROR`):

| Pending | Row | Before the lock | After the lock |
|---|---|---|---|
| `team_change` | bowl | Both new teams must be known, else 409 `TEAMS_NOT_KNOWN_ERROR`. Patch: the new `home_team` and `away_team`, `pending_change: null`, `reopened_at: now`. `clearPicks: { teamIds: <stored team ids that are not one of the new two> }`, `clearFirst: true`. `lockAt: undefined`. | Patch: `voided: true`, `void_reason: VOID_REASON_TEAMS`, `pending_change: null`; teams left as they are. `clearPicks: 'none'`. |
| `team_change` | playoff | Patch: the new teams, `pending_change: null`. `clearPicks: 'none'` (playoff picks follow the seeds). | Same as before the lock. |
| `canceled` | bowl | Patch: `included: false`, `pending_change: null`. `clearPicks: 'all'`, `clearFirst: false`. `lockAt`: recomputed without this game unless the lock is overridden. | Patch: `voided: true`, `void_reason: VOID_REASON_CANCELED`, `pending_change: null`. `clearPicks: 'none'`. |
| `canceled` | playoff | 409 `PLAYOFF_CANCEL_ERROR` | 409 `PLAYOFF_CANCEL_ERROR` |

`planVoid`: bowl rows only (400 `Only bowl games can be voided`); not locked → 409 `VOID_BEFORE_LOCK_ERROR`; `reason` goes through `normalizeEntryName` and must be 3 to 120 characters, else 400 `VOID_REASON_ERROR`; patch `voided: true`, `void_reason`, `pending_change: null`. `planUnvoid`: the row must be voided (409 `That game isn't voided.`) and the pool locked; patch `voided: false`, `void_reason: null`.

Sync (`sync.ts`): a stored row that is dropped (`included === false`) takes ESPN's teams directly on any change and never gets a `pending_change` (no pick counts on a dropped game, and a cancellation of a dropped game needs no decision). A stored row that is voided never gets a `pending_change` and its teams are left as stored. Everything else in `planSync` is unchanged, including that a bowl ESPN lists after entries are open or in arrives dropped.

Route (`/api/bowl/settings`), new actions `confirm_change { gameId, seen }`, `void_game { gameId, reason }`, `unvoid_game { gameId }`, and the reworked `set_included`. All four load the pool's games fresh, plan, then write in this order: when `clearFirst`, delete the picks (one `delete().eq('game_id', id).eq('team_id', teamId)` per departed team: never a filter string built from team ids), then patch the row; otherwise patch the row, then delete the picks (`'all'` → `delete().eq('game_id', id)`), and if that delete fails log it and still answer success (a pick on a dropped game counts for nothing). `set_included` true with `reopens` also writes `reopened_at: now`; false with `clearsPicks` deletes all the game's picks after the row is patched. `lockAt !== undefined` is written to the pool last. Each game patch is filtered on both `id` and `bowl_pool_id`. Replies: `{ success: true, lockAt? }` or `{ error }` with the plan's status.

- [ ] **Step 1: Write the failing planner tests.** `game-actions.test.ts`: one test per cell of the table above asserting the whole plan object (`toEqual`), plus: no pending → 409 `NOTHING_PENDING_ERROR`; `seen` naming different teams than the pending → 409 `CHANGED_AGAIN_ERROR`; `seen` of the wrong kind, `null`, or a string → 409 `CHANGED_AGAIN_ERROR`; a swap where one team stays (stored 10 v 20, new 10 v 30) gives `clearPicks: { teamIds: ['20'] }`; a full swap gives both stored ids; a swap to a TBD side before the lock → `TEAMS_NOT_KNOWN_ERROR`; a canceled first game moves `lockAt` to the next kickoff, and leaves it `undefined` when `lock_at_override` is true; `planVoid` before the lock → 409, with reasons `''`, `'no'` and a 121-character string → 400, with `'  Lightning,\n no result '` → `void_reason: 'Lightning, no result'`; `planUnvoid` on a row that is not voided → 409. `settings.test.ts` (replacing the `includeLockReason` tests): dropping a bowl with 116 entries while entries are open is allowed with `clearsPicks: true, reopens: false`; adding one with entries is allowed with `reopens: true`; adding one with a TBD team is refused while entries are open or any exist, and allowed when closed with none; adding a game that kicked off a minute ago → `KICKED_OFF_ERROR`; anything after the lock → `GAMES_LOCKED_ERROR`; a playoff row → 400.

- [ ] **Step 2: Run and see them fail.**

- [ ] **Step 3: Implement `game-actions.ts` and the `settings.ts` change;** fix the one import in `bowl-games-card.tsx` so the build is green (the card calls `includeChange` per row and disables a box whose change is not allowed, showing the reason as it shows the lock reason today).

- [ ] **Step 4: Write the failing sync tests** in `sync.test.ts`: a dropped row whose ESPN teams change gets the new teams and `pending_change: null`, with 116 entries and entries open; a dropped row ESPN marks canceled gets `pending_change: null`; a voided row whose ESPN teams change keeps its stored teams and gets `pending_change: null`; the existing held-change tests for included, live rows still pass untouched. Implement, run.

- [ ] **Step 5: Write the failing route tests** in `commissioner-routes.test.ts` (each new action is added to the file's existing "every commissioner route refuses a non-commissioner" table): `confirm_change` for a bowl swap deletes picks for the departed team id and then patches the row, in that order (assert the recorded call order), and a row patch that fails leaves the reply an error; `confirm_change` with a stale `seen` is 409 and records no delete and no update; a canceled bowl before the lock patches `included: false`, then deletes all its picks, then writes the pool's `lock_at`; `void_game` before the lock is 409; `set_included` true with entries writes `reopened_at`; `set_included` false with entries deletes the game's picks; a failed pick delete after a drop still answers `{ success: true }`. Implement the route, run.

- [ ] **Step 6: Run** `npm run test:run`, `npx tsc --noEmit`, eslint on changed files → pass.

- [ ] **Step 7: Commit** — `Bowl Buster: confirm a held change, drop, add or void a game with entries in`.

---

### Task 6: The schedule card

**Files:**
- Modify: `frontend/src/components/bowl/bowl-games-card.tsx`
- Test: `frontend/src/components/bowl/__tests__/commissioner-cards.test.tsx`

**Interfaces:**
- Consumes: `includeChange`, `seenOf`, the settings-route actions and their error strings (Task 5); `entryState` / the card's existing props (`bowlPool`, `games`, `entryCount`); `components/ui/alert-dialog.tsx`; `asTeam`.
- Produces: no new exports.

What the commissioner sees, per game row (stacked under `md`, no sideways scroll at 375px):

- **A held change.** Under the matchup: `ESPN now lists {Away} vs {Home}.` (a side ESPN has not named reads `TBD`) or `ESPN lists this game as canceled.`, and one button. Before the lock: `Use these teams` / `Drop this game`. After the lock (bowl rows): `Void this game`. The button opens a confirm dialog whose body states the consequence, then calls `confirm_change` with `seenOf(pending)`:
  - swap before the lock, pool has entries: `Picks on {departed team names} are cleared, and those entries will owe a new pick. Picks on {staying team} stay.` (the last sentence only when a team stays); with no entries: `The sheet will show the new teams.`
  - cancellation before the lock: `The game comes off the sheet and everyone's pick for it is deleted. This can't be undone.`
  - after the lock: `The game is voided: it scores 0 for everyone.`
  A 409 reply's message is shown in the row and the card's data is refreshed.
- **Include box.** Enabled or disabled by `includeChange` (the reason is the box's description when disabled). When the change `reopens` or `clearsPicks`, a confirm dialog first: adding → `All {entryCount} entries will owe a pick for {game}. You can email them from the Entries card.`; dropping → `Everyone's pick for {game} is deleted. This can't be undone.`
- **After the lock,** each bowl row shows `Void` (a dialog with a required reason field, 3 to 120 characters, error text `VOID_REASON_ERROR`) or, when voided, the text `Voided: {reason}` and `Undo void`.

- [ ] **Step 1: Write the failing tests:** a row with a `team_change` pending shows `ESPN now lists Miami vs Iowa State.` and `Use these teams` before the lock, `Void this game` after it; confirming posts `{ action: 'confirm_change', gameId, seen: { kind: 'team_change', home, away } }`; the dialog for a one-team swap with entries names the departed team and the staying team; a `canceled` pending shows `Drop this game`; with 116 entries, ticking a dropped bowl's Include box opens the dialog with `All 116 entries will owe a pick` and posts nothing until confirmed; with 0 entries it posts at once; a bowl with a TBD team has a disabled box described by `That game doesn't have both teams yet.` while entries are open; after the lock every Include box is disabled and each bowl row has `Void`; a voided row shows `Voided: Lightning, no result` and `Undo void`.

- [ ] **Step 2: Run and see them fail.**

- [ ] **Step 3: Implement.** One dialog component instance for the card, fed by the row that opened it.

- [ ] **Step 4: Run** the card tests, `npx tsc --noEmit`, eslint → pass.

- [ ] **Step 5: Commit** — `Bowl Buster: the schedule card confirms held changes and voids games`.

---

### Task 7: Fixing people and entries

**Files:**
- Create: `frontend/src/lib/bowl/entrant-admin.ts`, `frontend/src/components/bowl/entrant-manage-dialog.tsx`
- Modify: `frontend/src/lib/bowl/send.ts`, `frontend/src/app/api/bowl/entrants/route.ts`, `frontend/src/lib/data/bowl.ts`, `frontend/src/components/bowl/bowl-entrants-card.tsx`
- Test: `frontend/src/lib/bowl/__tests__/entrant-admin.test.ts` (new), `commissioner.test.ts`, `frontend/src/app/api/bowl/__tests__/commissioner-routes.test.ts`, `frontend/src/components/bowl/__tests__/commissioner-cards.test.tsx`

**Interfaces:**
- Consumes: `normalizeEmail` (Task 1), `normalizeEntryName`, `isEntrantToken`, the existing resend path in the entrants route (`buildConfirmationInput`, `sendConfirmation`).
- Produces:

```ts
// entrant-admin.ts
export const EMAIL_IN_USE_ERROR = 'Someone else in this pool already uses that email.'
export type EntrantUpdatePlan =
  | { ok: false; status: number; error: string }
  | { ok: true; patch: { name?: string; email?: string }; emailChanged: boolean }   // patch {} = nothing to do
export function planEntrantUpdate(current: { name: string; email: string }, input: { name?: unknown; email?: unknown }): EntrantUpdatePlan

// send.ts
export function newAccessToken(): string        // randomBytes(24).toString('hex'): the database default's format

// lib/data/bowl.ts: each entrant gains
entries: Array<{ id: string; entryName: string }>   // oldest first; entryCount stays
```

`planEntrantUpdate`: a `name` that is present must normalize (`normalizeEntryName`) to 1–60 characters, else 400 `Enter a name.`; an `email` that is present must pass `normalizeEmail`, else 400 `That doesn't look like an email address.`; a value equal to the current one after normalizing is left out of the patch; `emailChanged` is true only when the patch has an email.

Route actions (all under `requireBowlCommissioner`, every query filtered on `bowl_pool_id`):
- `update_entrant { entrantId, name?, email? }`: plan; an empty patch → `{ success: true, emailed: null }`. When the email changed the same single update also sets `access_token: newAccessToken()`, `confirmation_sent_at: null`, `confirmation_error: null`; a unique violation (Postgres code `23505`) → 409 `EMAIL_IN_USE_ERROR` with nothing changed. Then the confirmation for the person's most recent entry is sent (move the body of today's `resend` into a helper both actions call; the resend cooldown does not apply here). Reply `{ success: true, emailed: boolean | null }`. No reply or log line carries a token.
- `remove_entry { entryId }`: 404 `Entry not found.` unless the entry is in this pool. Delete it (its picks go with it by cascade). If the person then has no entries, delete the person. Reply `{ success: true, removedPerson: boolean }`.
- `set_active { entrantId, active: boolean }`: 404 when the person is not in this pool. Reply `{ success: true }`.

Card and dialog. Each person's row gets a `Manage` button (44px) and, when disabled, a `Disabled` tag. The dialog (`components/ui/dialog.tsx`, full width on phones) has: Name and Email fields with `Save` and, under Email, `Changing the email makes a new private link and sends it to the new address. The old link stops working.`; the person's entries, each with `Remove`, which asks `Remove “{entryName}”? Its picks are deleted. This can't be undone.` and, for an only entry, adds `It is {name}'s only entry, so {name} leaves the pool too.`; and `Disable link` / `Enable link` with `Disabled: the private link stops working and this email can't add entries. The entries stay in the pool.` Errors show inside the dialog; after a success the card's data refreshes. The footer line about Wednesday is removed.

- [ ] **Step 1: Write the failing tests.**
  - `entrant-admin.test.ts`: `planEntrantUpdate({ name: 'Pat', email: 'pat@example.com' }, { email: ' Pat@Example.COM ' })` → `{ ok: true, patch: {}, emailChanged: false }`; a new address → `patch: { email: 'new@example.com' }, emailChanged: true`; `{ name: '  Pat   S. ' }` → `patch: { name: 'Pat S.' }`; `{ name: '' }` → 400; `{ email: 'nope' }` → 400; `{}` → empty patch.
  - `commissioner-routes.test.ts` (the three actions join the non-commissioner refusal table): an email change writes one update holding `email`, an `access_token` matching `/^[a-f0-9]{48}$/` that differs from the old one, and null confirmation fields, then sends one confirmation; the reply body is exactly `{ success: true, emailed: true }`; a `23505` error gives 409 `EMAIL_IN_USE_ERROR` and sends nothing; a name-only change writes no `access_token` and sends nothing; `remove_entry` on a person's second entry replies `removedPerson: false` and deletes no person; on an only entry it deletes the person and replies `removedPerson: true`; an entry id from another pool is 404 with no delete; `set_active` false updates only `active`.
  - `commissioner.test.ts`: `getBowlData` returns each person's `entries` oldest first.
  - `commissioner-cards.test.tsx`: `Manage` opens the dialog with the person's name, email and entries; removing an only entry shows the "only entry" sentence; a disabled person shows the `Disabled` tag and `Enable link`; no text on the card contains `Wednesday`.

- [ ] **Step 2: Run and see them fail.**

- [ ] **Step 3: Implement** planner, `newAccessToken`, route actions, loader, dialog, card.

- [ ] **Step 4: Run** `npm run test:run`, `npx tsc --noEmit`, eslint → pass.

- [ ] **Step 5: Commit** — `Bowl Buster: fix a name or email, remove an entry, disable a person`.

---

### Task 8: Who owes a pick, and the notice

**Files:**
- Create: `frontend/src/lib/bowl/repick.ts`
- Modify: `frontend/src/lib/bowl/emails.ts`, `send.ts`, `frontend/src/lib/data/bowl.ts`, `frontend/src/app/api/bowl/entrants/route.ts`, `frontend/src/components/bowl/bowl-entrants-card.tsx`
- Test: `frontend/src/lib/bowl/__tests__/repick.test.ts` (new), `emails.test.ts`, `send.test.ts`, `commissioner.test.ts`, `frontend/src/app/api/bowl/__tests__/commissioner-routes.test.ts`, `frontend/src/components/bowl/__tests__/commissioner-cards.test.tsx`

**Interfaces:**
- Consumes: `bowl_games.reopened_at` (set in Task 5), `bowl_entrants.repick_notice_sent_at` / `repick_notice_error` (Controller section), `asTeam`, `bowlEntryUrl`, `fmtLockLabel`, `EMAIL_SEND_TIMEOUT_MS`.
- Produces:

```ts
// repick.ts
export interface Owed { entrantId: string; entryId: string; entryName: string; gameId: string; gameLabel: string; reopenedAt: string }
/** Bowl rows that are included, not voided, have both teams, and have reopened_at set. Only these can be owed. */
export function reopenedGameIds(games: BowlGameRow[]): string[]
/** One Owed per entry per reopened game the entry has no counting pick for. gameLabel: `${name}: ${away} vs ${home}`. Sorted by entrantId, entryId, gameId. */
export function owedPicks(args: {
  games: BowlGameRow[]
  entries: Array<{ id: string; entrant_id: string; entry_name: string }>
  picks: Array<{ entry_id: string; game_id: string; team_id: string }>   // picks for the reopened games only
}): Owed[]
export type NoticeMode = 'new' | 'all'
/** send: who to email now, in entrantId order. skipped: people who owe a pick but whose confirmation never went out. */
export function noticeTargets(args: {
  owed: Owed[]
  entrants: Array<{ id: string; active: boolean; confirmation_sent_at: string | null; repick_notice_sent_at: string | null }>
  mode: NoticeMode
}): { send: string[]; skipped: string[] }

// emails.ts
export interface RepickNoticeInput { poolName: string; name: string; lockAt: string; entries: Array<{ entryName: string; games: string[] }> }
export function repickNoticeEmail(input: RepickNoticeInput, url: string): { subject: string; html: string }   // subject: `Pick needed: ${poolName}`

// send.ts
export type NoticeOutcome = 'sent' | 'failed' | 'quota'
export async function sendRepickNotice(admin: Admin, entrantId: string, input: RepickNoticeInput, slug: string): Promise<NoticeOutcome>
export const REPICK_SEND_GAP_MS = 250
export const REPICK_SEND_BUDGET_MS = 18_000

// lib/data/bowl.ts
// each entrant gains: owes: number; repick_notice_sent_at: string | null; repick_notice_error: string | null
// BowlDashboardData gains: owed: { people: number; entries: number; notEmailed: number; skipped: number }
```

Rules. `noticeTargets`: only active people with at least one `Owed`. A person whose `confirmation_sent_at` is null goes to `skipped` (their address has never accepted an email; fix it first). Mode `new` sends to a person only when `repick_notice_sent_at` is null or earlier than the newest `reopenedAt` among what they owe; mode `all` sends to everyone not skipped. `owed.notEmailed` on the dashboard is `noticeTargets(..., 'new').send.length`.

The email: one per person. It says a game on their sheet changed and their entry has no pick for it, lists each entry name with its games (`gameLabel`), says when picks lock (`fmtLockLabel`), and has one button, `Make my picks`, to their private link. Escaped as `confirmationEmail` escapes; same look. `sendRepickNotice` reads the address and token itself (as `sendConfirmation` does), races the send against `EMAIL_SEND_TIMEOUT_MS`, stamps `repick_notice_sent_at` and clears the error on success, stamps `repick_notice_error` otherwise, and returns `'quota'` when Resend's error name is `daily_quota_exceeded`. It never throws and never logs the address or the token.

Route action `notify_repick { mode: 'new' | 'all' }` (`maxDuration` stays 30): load games, entries, the picks for `reopenedGameIds` only (pages of 1000 in a fixed order, as `getEntrantByToken` pages), the pool's people; compute targets; send one at a time, waiting `REPICK_SEND_GAP_MS` between sends, stopping when the list is done, when `REPICK_SEND_BUDGET_MS` has passed, or on the first `'quota'`. Reply `{ success: true, sent, failed, remaining, skipped, quota: boolean }` (`remaining`: targets not attempted).

Card. When `owed.people > 0`, above the list: `{people} people owe a pick ({entries} entries).` and a button `Email them ({notEmailed})` (hidden when `notEmailed` is 0) that confirms first: `Sends one email to each of {notEmailed} people with their private link. The email service allows about 100 a day across all pools.` While running the card calls the action again as long as the last reply had `remaining > 0`, `sent > 0` and `quota` false, showing `Emailed {done} of {notEmailed}…`. Afterwards: a `quota` reply shows `The email service's daily limit is used up. The rest can go tomorrow.`; `failed > 0` shows `{failed} could not be sent. See “Notice not sent” on their rows.`; `skipped > 0` shows `{skipped} skipped: their confirmation email never went out. Fix the email first.` A second button, `Remind everyone who still owes ({people})`, sends mode `all` behind the same confirm. Each owing person's row shows `Owes {n}`; a switch `Owes a pick` beside the existing `Email not sent` switch filters the list to them.

- [ ] **Step 1: Write the failing pure tests.** `repick.test.ts`: with games g1 (reopened, 10 v 20), g2 (never reopened), g3 (reopened but dropped) and entries e1 (pick on 10 for g1), e2 (pick on 99 for g1), e3 (no g1 pick): `reopenedGameIds` is `['g1']`; `owedPicks` returns exactly e2 and e3 for g1 with `gameLabel` `'Pop-Tarts Bowl: Iowa State vs Miami'` (away first); a voided g1, or a g1 with a TBD side, owes nothing. `noticeTargets`: a disabled person is in neither list; a person with `confirmation_sent_at: null` is in `skipped` in both modes; in mode `new` a person stamped after the game reopened is left out, one stamped before it is included, and after a second game reopens later the first is included again; mode `all` includes both; two calls with the same input give the same order. `emails.test.ts`: the subject is `Pick needed: Bowl Buster Test`; the html contains each entry name and game label escaped (an entry named `<b>x</b>` appears as text), the lock label, and the given URL exactly once.

- [ ] **Step 2: Run and see them fail; implement `repick.ts` and `repickNoticeEmail`; run.**

- [ ] **Step 3: Write the failing `send.test.ts` tests** (the file's existing Resend fake): success stamps `repick_notice_sent_at` and nulls the error and returns `'sent'`; an error named `daily_quota_exceeded` returns `'quota'` and stamps the error; any other error or a timeout returns `'failed'`; a thrown fake does not escape; no `console` argument contains the address or the token. Implement, run.

- [ ] **Step 4: Write the failing loader test** in `commissioner.test.ts`: `getBowlData` requests picks with an `in('game_id', ['g1'])` filter (never all picks), and returns `owes` per person and `owed: { people: 2, entries: 2, notEmailed: 2, skipped: 0 }` for the fixture above; with no reopened game it requests no picks and `owed.people` is 0. Implement, run.

- [ ] **Step 5: Write the failing route tests** (`notify_repick` joins the refusal table): three targets and a fake sender → three sends in entrant-id order and `{ sent: 3, failed: 0, remaining: 0, skipped: 0, quota: false }`; a sender that reports `'quota'` on the second send → no third send, `{ sent: 1, failed: 0, remaining: 1, quota: true }`; with fake timers and a sender that takes 10 s each, the run stops after the budget and reports the rest as `remaining`; calling mode `new` again after a full run sends nothing; mode other than `new` / `all` → 400. Implement, run.

- [ ] **Step 6: Write the failing card tests:** the banner and `Email them (2)` show for the fixture and are absent when nobody owes; confirming posts `{ action: 'notify_repick', mode: 'new' }`; a reply with `remaining: 1, sent: 1` triggers one more call, and a reply with `sent: 0` or `quota: true` stops; the quota sentence shows on a `quota` reply; `Owes 1` shows on the row and the `Owes a pick` switch filters the list. Implement, run.

- [ ] **Step 7: Run** `npm run test:run`, `npx tsc --noEmit`, eslint → pass.

- [ ] **Step 8: Commit** — `Bowl Buster: see who owes a pick and email them`.

---

### Task 9: Seed corrections re-match the playoff games; notes; the checks

**Files:**
- Modify: `frontend/src/lib/bowl/sync.ts`, `frontend/src/app/api/bowl/settings/route.ts`, `frontend/src/components/bowl/bowl-seeds-card.tsx` (one line of copy), `CLAUDE.md`
- Test: `frontend/src/lib/bowl/__tests__/sync.test.ts`, `frontend/src/app/api/bowl/__tests__/commissioner-routes.test.ts`

**Interfaces:**
- Consumes: `syncBowlPool(admin, bowlPoolId)` (`server.ts`), `planSetSeeds`, `roundOf`.
- Produces: `detachedSlotPatch(round: Exclude<Round, 'bowl'>): GameUpdate` in `sync.ts`: the slot's placeholder name (the `SLOT_NAMES` entry), `espn_event_id`, `home_team`, `away_team`, `kickoff_at`, `home_score`, `away_score`, `period`, `clock`, `odds_details`, `odds_provider`, `pending_change` all null, `kickoff_tbd: false`, `status: 'scheduled'`.

Why: a playoff row is matched to an ESPN event by the seeds in force at that sync. When the commissioner corrects the seeds (only possible before any entry, entries closed), rows matched under the old seeds must let go so the next sync matches them again. `set_seeds`, after writing the seeds: patch every playoff row of the pool with `detachedSlotPatch`, then run `syncBowlPool`. Reply `{ success: true, synced: boolean }` (`synced` false when ESPN could not be reached: the seeds are saved, the rows stay detached, and the card's sync error shows as it does today). The seeds card adds, after a save with `synced: false`: `Seeds saved. Press Sync to match the playoff games again.`

- [ ] **Step 1: Write the failing tests.** `sync.test.ts`: `detachedSlotPatch('qf')` equals the object described, with `name: 'Quarterfinal'`; a `planSync` over rows patched this way attaches each ESPN playoff event to the slot the new seeds give it (use the 2025 fixture: with seeds 8 and 9 swapped the 8-v-9 event still lands in R1A; with seeds 5↔6 and 11↔12 both swapped, the two First Round events trade slots R1D and R1C). `commissioner-routes.test.ts`: `set_seeds` writes the seeds, then patches the playoff rows only (no bowl row), then calls the sync; a sync failure still answers `{ success: true, synced: false }`.

- [ ] **Step 2: Run and see them fail; implement; run.**

- [ ] **Step 3: Update `CLAUDE.md`** (the Bowl Buster parts only; other pool types' lines untouched). Replace the lines this plan makes untrue and add the new rules, each as one plain sentence: plan 2 of 4 is built (status paragraph and the last Notes bullet); the pick-counts rule and that plan 3's scoring must use it (a pick whose team is not one of the game's two scores as no pick); bowls can be dropped before the lock at any time and added when both teams are known, and adding one with entries in reopens it for everyone (replaces the "can't be added or dropped once entries exist" note); sync never raises a pending change on a dropped or voided row; a held change is confirmed from the schedule card and what each confirm does before and after the lock; re-pick and edit run until the lock even with entries closed, and what `allow_edits` adds; `POST /api/bowl/entry` and `bowl_save_entry_picks` in the routes and RPC lists, the two new `bowl_entrants` columns in the table list; the commissioner's entry fixes and decisions 4–6; the notice email is button-only, one per person, counted against the shared free quota; `set_seeds` detaches and re-syncs the playoff rows; new files in the Key Files table (`entry-save.ts`, `game-actions.ts`, `repick.ts`, `entrant-admin.ts`, the edit page, `repick-form.tsx`, `entrant-manage-dialog.tsx`).

- [ ] **Step 4: Run everything** — `npm run test:run`, `npx tsc --noEmit`, eslint on every file this plan changed, `NODE_USE_SYSTEM_CA=0 npm run build`. The Desperation diff command prints nothing. Commit — `Bowl Buster: seed corrections re-match the playoff games; notes for plan 2`.

- [ ] **Step 5 (Controller): run-through in the browser at 375px wide** on `Bowl Buster Replay 2025`, with the dev server that is already running. SQL setup steps are the controller's; undo each when done.
  1. Setup: set `confirmation_sent_at = null` on the pool's `@example.com` people, so the only notice targets are the demo person on Resend's test address and the "Test Player" person. Put a `team_change` pending on one bowl (one team staying, the other replaced by a team from another bowl row) and note how many entries picked the departing team.
  2. Schedule card: the held change reads right; `Use these teams` → dialog names the departing and staying teams → confirm. The row shows the new teams, the pending line is gone.
  3. Entries card: `N people owe a pick` matches the count from step 1 (people, not entries); the skipped count is shown; `Email them` sends at most two emails; a second press of mode `new` sends none.
  4. The demo person's private page: `Needs a pick` on the right entries only; save a pick; the block goes; the Entries card count drops by one after a refresh. With edits off there is no `Edit picks` button.
  5. Turn on `Let people change their picks until the lock`: `Edit picks` appears; change two bowl picks, the champion and the entry name; `Save changes` returns to the entries page showing them. Close entries: the edit page still saves. Turn the setting off again.
  6. Drop a bowl (dialog warns the picks are deleted), then add it back (dialog says all entries will owe a pick): the count jumps to every person; drop it again to end clean.
  7. `Manage` on the demo person: change the name; change the email to a second Resend test address and confirm the old private link now 404s and the new one arrived by email (read the new token by SQL, never print it); remove one of their entries; disable them (link 404s) and enable them again.
  8. After-lock checks: set the pool's `lock_at` to the past by SQL. Include boxes are disabled; `Void` with a reason shows `Voided: …`; `Undo void` restores it; the private page shows no re-pick block and no `Edit picks`; a save request replayed from the browser console is refused with the locked message. Restore `lock_at`.
  9. Undo the setup from step 1. Run the Desperation check from Global Constraints. Record in the ledger what was seen, with the count of real emails sent (expected: 4 or fewer).

---

## Self-review notes (kept for the executor)

- Spec rule 7 → Task 4 (+ the existing `set_allow_edits`). Rule 8 → Tasks 1–3 (re-pick), 5–6 (confirm, picks on the staying team kept), 8 (who owes, email; decision 1). "Not re-picked by the lock scores 0" is plan 3's scoring, which must use the pick-counts rule (Task 9 writes that down). Rule 9 and rule 10 after the lock → Task 5 void outcomes. Rule 10 before the lock and rule 11 → Task 5 `set_included` / canceled outcome. §6.4 → Tasks 5–6 (decision 2 for "by hand"). §6.5 → Tasks 3–4. §6.8 → Tasks 6–8.
- Not covered on purpose: a control for the lock-time override, and trusting scores only on rows with no pending change (both plan 3); assigning a playoff slot by hand (plan 4).
- Names used across tasks: `beforeLock`, `missingPicks`, `normalizeEmail`, `validateRepick` (Task 1); `EntrantView.beforeLock / allowEdits / sheet / entries[].saved / entries[].needsPick`, `saveEntry`, `SaveResult` (Task 2); `includeChange`, `planSetIncluded`, `planConfirmChange`, `planVoid`, `planUnvoid`, `seenOf`, `SeenChange` (Task 5); `planEntrantUpdate`, `newAccessToken` (Task 7); `reopenedGameIds`, `owedPicks`, `noticeTargets`, `repickNoticeEmail`, `sendRepickNotice` (Task 8); `detachedSlotPatch` (Task 9).
