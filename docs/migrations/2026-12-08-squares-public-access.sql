-- NOT YET APPLIED
--
-- Squares public access (audit of 2026-12-05, finding 8 database part, and new finding C)
-- Written 2026-12-08. Take a database snapshot first (above all nd_*). Test on a Supabase
-- branch before production. Touches sq_* only: no nd_*, bb_* or bowl_* table, policy or
-- function, and no row is inserted, updated or deleted.
--
-- What it changes
--   1. sq_squares: anon (the public key, signed out) may read only
--      id, sq_pool_id, row_index, col_index, participant_name. Today it can also read
--      verified (who has paid), user_id and claimed_at.
--   2. anon loses INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER and REFERENCES on all five
--      sq_* tables (sq_pools, sq_games, sq_squares, sq_winners, sq_score_changes). Today
--      only RLS stops an anon write; nothing in the app writes to them as anon. anon keeps
--      SELECT on sq_pools, sq_games, sq_winners and sq_score_changes (the public page
--      reads them). Nothing is revoked from authenticated.
--   3. Drops the legacy member policies "Approved members can claim squares" (INSERT) and
--      "Members can unclaim own squares" (DELETE) on sq_squares. Squares are claimed and
--      released by the commissioner only ("Commissioners can manage squares"); user_id is
--      null on every row today.
--   4. replace_sq_game_winners refuses a winner whose square_id is not a square of the
--      game's own pool (raises before deleting anything). A null square_id (no square at
--      that spot) is still allowed. Same signature, still SECURITY INVOKER, same body
--      otherwise.
--
-- Why
--   The public page and its realtime feed need only the five sq_squares columns above, so
--   the paid flag and account link of every player in every public pool should not be
--   readable with the public key. Write privileges anon never uses are removed so a future
--   policy mistake cannot open them. The member policies are left over from when players
--   claimed their own squares. The RPC check stops a commissioner (or a bug) recording a
--   winner that points at another pool's square.
--
-- The app is ready for this before it is applied: the public page and its link-preview
-- image name their columns (no select('*') on sq_games, sq_winners, sq_score_changes),
-- and its realtime handlers read only id, row_index, col_index, participant_name from
-- sq_squares rows.
--
-- KNOWN RISK, verify first (on the branch): Supabase Realtime postgres_changes delivers a
-- sq_squares row to anon only if anon can SELECT it. With table-level SELECT replaced by a
-- column-level grant, check that a square claimed by the commissioner still appears live
-- on the public page. If it does not, run the rollback section below.
--
-- After applying, check:
--   1. /view/<slug> of a public squares pool loads (grid, games, winners).
--   2. With /view/<slug> open, a square claimed by the commissioner appears live on the
--      public page without a reload.
--   3. With /view/<slug> open, a winner recorded for one of its games appears live on the
--      public page (and a re-recorded winner replaces the old one).

begin;

-- 1. sq_squares: anon reads five columns only
revoke select on public.sq_squares from anon;
grant select (id, sq_pool_id, row_index, col_index, participant_name)
  on public.sq_squares to anon;

-- 2. anon never writes to a sq_* table
revoke insert, update, delete, truncate, trigger, references
  on public.sq_pools, public.sq_games, public.sq_squares, public.sq_winners, public.sq_score_changes
  from anon;

-- 3. Legacy member policies: only the commissioner claims and releases squares
drop policy if exists "Approved members can claim squares" on public.sq_squares;
drop policy if exists "Members can unclaim own squares" on public.sq_squares;

-- 4. A winner's square must belong to the game's pool
create or replace function public.replace_sq_game_winners(
  p_sq_game_id uuid,
  p_winners jsonb,
  p_filter_payout numeric default null::numeric,
  p_filter_win_types text[] default null::text[]
)
returns void
language plpgsql
set search_path to 'public'
as $function$
declare
  v_pool_id uuid;
  v_bad_square uuid;
begin
  select sq_pool_id into v_pool_id from sq_games where id = p_sq_game_id;

  -- Any non-null square_id that is not a square of this game's pool (an unknown game
  -- has no pool, so every non-null square_id is refused for it)
  select (w->>'square_id')::uuid into v_bad_square
  from jsonb_array_elements(coalesce(p_winners, '[]'::jsonb)) as w
  where w->>'square_id' is not null
    and not exists (
      select 1 from sq_squares s
      where s.id = (w->>'square_id')::uuid
        and s.sq_pool_id = v_pool_id
    )
  limit 1;

  if v_bad_square is not null then
    raise exception 'square % is not in this game''s pool', v_bad_square;
  end if;

  delete from sq_winners
  where sq_game_id = p_sq_game_id
    and (p_filter_payout is null or payout = p_filter_payout)
    and (p_filter_win_types is null or win_type = any(p_filter_win_types));

  insert into sq_winners (sq_game_id, square_id, win_type, winner_name, payout)
  select
    p_sq_game_id,
    (w->>'square_id')::uuid,
    w->>'win_type',
    w->>'winner_name',
    (w->>'payout')::numeric
  from jsonb_array_elements(coalesce(p_winners, '[]'::jsonb)) as w;
end;
$function$;

commit;

-- ---------------------------------------------------------------------------
-- Rollback (puts back exactly what was there on 2026-12-08):
--
-- begin;
--
-- -- 1. anon reads every sq_squares column again
-- revoke select (id, sq_pool_id, row_index, col_index, participant_name)
--   on public.sq_squares from anon;
-- grant select on public.sq_squares to anon;
--
-- -- 2. anon's table privileges as before (RLS still blocks its writes)
-- grant insert, update, delete, truncate, trigger, references
--   on public.sq_pools, public.sq_games, public.sq_squares, public.sq_winners, public.sq_score_changes
--   to anon;
--
-- -- 3. The two member policies, exactly as read from pg_policies on 2026-12-08
-- --    (role public, permissive; both use the same expression)
-- create policy "Approved members can claim squares" on public.sq_squares
--   as permissive for insert to public
--   with check (
--     ((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
--        FROM (sq_pools sp
--          JOIN pool_memberships pm ON ((pm.pool_id = sp.pool_id)))
--       WHERE ((sp.id = sq_squares.sq_pool_id) AND (pm.user_id = ( SELECT auth.uid() AS uid)) AND (pm.status = 'approved'::text) AND (sp.numbers_locked = false)))))
--   );
-- create policy "Members can unclaim own squares" on public.sq_squares
--   as permissive for delete to public
--   using (
--     ((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
--        FROM (sq_pools sp
--          JOIN pool_memberships pm ON ((pm.pool_id = sp.pool_id)))
--       WHERE ((sp.id = sq_squares.sq_pool_id) AND (pm.user_id = ( SELECT auth.uid() AS uid)) AND (pm.status = 'approved'::text) AND (sp.numbers_locked = false)))))
--   );
--
-- -- 4. The function's original body (no square check)
-- create or replace function public.replace_sq_game_winners(
--   p_sq_game_id uuid,
--   p_winners jsonb,
--   p_filter_payout numeric default null::numeric,
--   p_filter_win_types text[] default null::text[]
-- )
-- returns void
-- language plpgsql
-- set search_path to 'public'
-- as $function$
-- begin
--   delete from sq_winners
--   where sq_game_id = p_sq_game_id
--     and (p_filter_payout is null or payout = p_filter_payout)
--     and (p_filter_win_types is null or win_type = any(p_filter_win_types));
--
--   insert into sq_winners (sq_game_id, square_id, win_type, winner_name, payout)
--   select
--     p_sq_game_id,
--     (w->>'square_id')::uuid,
--     w->>'win_type',
--     w->>'winner_name',
--     (w->>'payout')::numeric
--   from jsonb_array_elements(coalesce(p_winners, '[]'::jsonb)) as w;
-- end;
-- $function$;
--
-- commit;
-- ---------------------------------------------------------------------------
