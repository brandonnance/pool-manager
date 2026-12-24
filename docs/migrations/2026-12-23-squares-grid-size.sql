-- In production since 2026-12-23, before the code in the same commit (local backup taken first).
-- The code cannot open, score or make a Squares pool without this column.
--
-- A Squares pool's grid is 10×10 (as every pool so far) or 5×5. The draw still stores ten shuffled
-- digits each way; a 5×5 reads them in pairs (lib/squares/grid-size.ts).
-- Design: docs/superpowers/specs/2026-12-23-squares-5x5-design.md
--
-- Every existing pool reads 10. No existing row is otherwise changed, and the table's own grants and
-- access rules cover the new column (public to read, whoever runs the pool to write).

begin;
set local lock_timeout = '3s';

alter table public.sq_pools
  add column grid_size smallint not null default 10
  constraint sq_pools_grid_size_check check (grid_size in (5, 10));

comment on column public.sq_pools.grid_size is 'Rows and columns of the grid: 10 or 5. Fixed when the pool is made.';

-- The size never changes: every square and every recorded winner is a position on this grid.
-- The rest is as it was (2026-12-06-squares-audit-backstops.sql).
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

commit;

-- Rollback, only while no 5×5 pool exists (code first, then this):
--   begin;
--   create or replace function public.sq_pools_guard_locked_numbers() returns trigger
--     language plpgsql set search_path = public as $$
--   begin
--     if old.numbers_locked is true then
--       if new.numbers_locked is distinct from true then
--         raise exception 'Numbers are locked for this pool and cannot be unlocked' using errcode = 'check_violation';
--       end if;
--       if new.row_numbers is distinct from old.row_numbers or new.col_numbers is distinct from old.col_numbers then
--         raise exception 'Numbers are locked for this pool and cannot be drawn again' using errcode = 'check_violation';
--       end if;
--     end if;
--     return new;
--   end;
--   $$;
--   alter table public.sq_pools drop column grid_size;
--   commit;
