-- Squares bowl season: schema for games, per-game include/exclude and server-side score refresh.
--
-- NOT YET APPLIED. Take the database snapshot first (above all the nd_* tables).
-- Additive only, sq_* only: no existing row is rewritten, updated or deleted.
--   * widening a CHECK validates existing rows (a scan), it does not change them
--   * ADD COLUMN ... DEFAULT <constant> is metadata-only on Postgres 11+
--   * the index was checked on 2026-12-06: no pool has the same espn_game_id twice
--
-- After applying: regenerate frontend/src/types/database.ts (the three new columns are
-- hand-added there so the branch type-checks before the migration exists).

begin;

-- 1. Rounds. Existing values are kept exactly; five bowl-season rounds are added.
alter table public.sq_games drop constraint sq_games_round_check;
alter table public.sq_games add constraint sq_games_round_check check (
  round = any (array[
    'wild_card'::text, 'divisional'::text, 'conference'::text, 'super_bowl'::text,
    'single_game'::text,
    'mm_r64'::text, 'mm_r32'::text, 'mm_s16'::text, 'mm_e8'::text, 'mm_f4'::text, 'mm_final'::text,
    'cfb_bowl'::text, 'cfp_r1'::text, 'cfp_qf'::text, 'cfp_sf'::text, 'cfp_final'::text
  ])
);

-- 2. Include / exclude a game. Every existing game stays included.
alter table public.sq_games add column included boolean not null default true;

comment on column public.sq_games.included is
  'false = left out by the commissioner: hidden publicly, records no winners, never blocks Complete Pool';

-- 3. Throttle for the server-side score refresh: the last time a page view claimed the
--    right to call ESPN for this pool. NULL = never.
alter table public.sq_pools add column scores_synced_at timestamptz;

comment on column public.sq_pools.scores_synced_at is
  'Last server-side ESPN score refresh claim; used to allow one refresh per minute per pool';

-- 4. "Load games from ESPN" matches on espn_game_id, so a pool must not hold one twice.
create unique index sq_games_pool_espn_game_unique
  on public.sq_games (sq_pool_id, espn_game_id)
  where espn_game_id is not null;

commit;

-- Rollback (only if nothing has used the new values yet):
--   drop index public.sq_games_pool_espn_game_unique;
--   alter table public.sq_pools drop column scores_synced_at;
--   alter table public.sq_games drop column included;
--   -- and restore sq_games_round_check without the five cfb_/cfp_ values
