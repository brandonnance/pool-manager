-- In production since 2026-12-23, before the code in the same commit: the older code ignores the column,
-- and without it the new code answers every public Squares page, of every kind, with "not found".
--
-- One-game Squares pools pick which moments have a winner: Q1, halftime, Q3, and always the final
-- (lib/squares/win-moments.ts). Every existing pool keeps its rules: all four quarters is the
-- default, and a pool scored on every score reads only its final whatever is stored here.
-- Design: docs/superpowers/specs/2026-12-23-squares-pick-the-moments-design.md
--
-- The table's own grants and access rules cover the new column.

begin;
set local lock_timeout = '3s';

alter table public.sq_pools
  add column win_moments text[] not null default '{q1,halftime,q3,final}'
  constraint sq_pools_win_moments_check check (
    win_moments <@ array['q1', 'halftime', 'q3', 'final'] and 'final' = any (win_moments)
  );

comment on column public.sq_pools.win_moments is
  'One-game pools: the moments that have a winner, always with final. Read with scoring_mode through lib/squares/win-moments.ts. Unused by pools of many games.';

-- What counts cannot change once a game has started or has a winner: the winners already saved would
-- no longer be the ones the rules give. The rest is as it was (2026-12-23-squares-grid-size.sql).
create or replace function public.sq_pools_guard_locked_numbers()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.grid_size is distinct from old.grid_size then
    raise exception 'The size of a grid cannot be changed'
      using errcode = 'check_violation';
  end if;
  if (new.scoring_mode is distinct from old.scoring_mode or new.win_moments is distinct from old.win_moments)
     and exists (
       select 1 from sq_games g
       where g.sq_pool_id = old.id
         and (g.status in ('in_progress', 'final') or exists (select 1 from sq_winners w where w.sq_game_id = g.id))
     ) then
    raise exception 'The game has started, so when winners are picked cannot change'
      using errcode = 'check_violation';
  end if;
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

-- The change history records it too (2026-12-17-change-history.sql; words in lib/history/lines.ts)
drop trigger record_update on public.sq_pools;
create trigger record_update after update on public.sq_pools
  referencing old table as old_rows new table as new_rows
  for each statement execute function public.record_change('numbers_locked reverse_scoring public_slug scoring_mode win_moments', '');

commit;

-- Rollback, only while no pool uses fewer than four quarters (code first, then this):
--   begin;
--   drop trigger record_update on public.sq_pools;
--   create trigger record_update after update on public.sq_pools
--     referencing old table as old_rows new table as new_rows
--     for each statement execute function public.record_change('numbers_locked reverse_scoring public_slug', '');
--   (put sq_pools_guard_locked_numbers() back from 2026-12-23-squares-grid-size.sql)
--   alter table public.sq_pools drop column win_moments;
--   commit;
