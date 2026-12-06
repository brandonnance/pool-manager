-- Squares audit backstops (audit of 2026-12-05, findings 1 and 3)
-- Written 2026-12-06. NOT APPLIED. Take a database snapshot first (above all nd_*).
--
-- Touches sq_* only. Additive: one trigger function + trigger on sq_pools, one
-- unique index on sq_winners. No existing row is rewritten or deleted. Nothing
-- here touches bb_teams or any nd_* table, policy or function.
--
-- The app already protects both cases in code (branch claude/squares-bowl-season-6f7adc):
--   * "Lock Numbers" only writes to a pool whose numbers are not locked yet
--   * "Mark Game Final" replaces the final winners in one transaction
-- These are the database's own guarantee, for a stale tab, an old client or a
-- direct API call. The app works the same with or without this file applied.
--
-- Test on a Supabase branch before production.

begin;

-- 1. Grid numbers cannot be changed, and the lock cannot be taken off, once
--    numbers are locked: every recorded winner points at a square by position.
--    Runs as the caller (not SECURITY DEFINER). A super admin fixing a pool by
--    hand can still do so by disabling the trigger for that statement.
create or replace function public.sq_pools_guard_locked_numbers()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.numbers_locked is true then
    if new.numbers_locked is distinct from true then
      raise exception 'Numbers are locked for this pool and cannot be unlocked'
        using errcode = 'check_violation';
    end if;
    if new.row_numbers is distinct from old.row_numbers
       or new.col_numbers is distinct from old.col_numbers then
      raise exception 'Numbers are locked for this pool and cannot be drawn again'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists sq_pools_guard_locked_numbers on public.sq_pools;
create trigger sq_pools_guard_locked_numbers
  before update on public.sq_pools
  for each row execute function public.sq_pools_guard_locked_numbers();

-- 2. One final-score winner of each kind per game. The existing unique index
--    sq_winners_game_win_type_unique deliberately leaves out every win type
--    starting with 'score_change', which also left the two FINAL types
--    unprotected. Checked 2026-12-05: no duplicate rows exist today.
--    If this statement fails, duplicates have appeared since; find them with:
--      select sq_game_id, win_type, count(*) from sq_winners
--      where win_type in ('score_change_final','score_change_final_reverse')
--      group by 1,2 having count(*) > 1;
create unique index if not exists sq_winners_final_per_game_unique
  on public.sq_winners (sq_game_id, win_type)
  where win_type in ('score_change_final', 'score_change_final_reverse');

commit;

-- Rollback:
--   drop trigger if exists sq_pools_guard_locked_numbers on public.sq_pools;
--   drop function if exists public.sq_pools_guard_locked_numbers();
--   drop index if exists public.sq_winners_final_per_game_unique;

-- ---------------------------------------------------------------------------
-- NOT INCLUDED, for Brandon to decide (audit finding 8, public exposure):
-- anyone with the public key can read sq_squares.verified (who has paid) and
-- user_id. The fix is column-level grants for the anon role:
--
--   revoke select on public.sq_squares from anon;
--   grant select (id, sq_pool_id, row_index, col_index, participant_name)
--     on public.sq_squares to anon;
--
-- It is left out because it changes what the live public page and its realtime
-- feed may read, and could not be tried here: an anon query that asks for a
-- revoked column fails outright instead of returning less. The public page only
-- asks for the five columns above, but this needs a run on a Supabase branch
-- with /view/<slug> open (grid loads, a square claimed elsewhere appears live)
-- before it goes to production.
-- ---------------------------------------------------------------------------
