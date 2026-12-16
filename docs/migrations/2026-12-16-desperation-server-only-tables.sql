-- Applied to production on 2026-12-16 (local backup taken first).
--
-- NFL Desperation entries, picks and week scores are read and written by the server only,
-- the same rule the bowl_* entry tables follow: row security on, no policy, and no
-- privilege for anon or authenticated. Every page and route already uses the service role
-- after its own check, so nothing on the site changes.
--
-- No row is inserted, updated or deleted. nd_pools, nd_weeks, nd_games and every other
-- table are untouched. Deleting a pool still deletes its entries, picks and scores: those
-- cascades run as the tables' owner.
--
-- Deploy the app code first: the commissioner's pool page must already read entries and
-- scores with the service role. To go back to older app code, run the rollback first.

begin;
set local lock_timeout = '3s';

drop policy nd_entries_commissioner_all on public.nd_entries;
drop policy nd_picks_commissioner_all on public.nd_picks;
drop policy nd_week_scores_commissioner_all on public.nd_week_scores;

revoke all on public.nd_entries, public.nd_picks, public.nd_week_scores from anon, authenticated;

commit;

-- ---------------------------------------------------------------------------
-- Rollback:
--
-- begin;
-- grant all on public.nd_entries, public.nd_picks, public.nd_week_scores to anon, authenticated;
-- create policy nd_entries_commissioner_all on public.nd_entries for all using (is_super_admin() OR (EXISTS (
--   SELECT 1 FROM nd_pools np WHERE np.id = nd_entries.nd_pool_id AND is_pool_commissioner(np.pool_id))));
-- create policy nd_picks_commissioner_all on public.nd_picks for all using (is_super_admin() OR (EXISTS (
--   SELECT 1 FROM nd_entries e JOIN nd_pools np ON np.id = e.nd_pool_id
--   WHERE e.id = nd_picks.entry_id AND is_pool_commissioner(np.pool_id))));
-- create policy nd_week_scores_commissioner_all on public.nd_week_scores for all using (is_super_admin() OR (EXISTS (
--   SELECT 1 FROM nd_entries e JOIN nd_pools np ON np.id = e.nd_pool_id
--   WHERE e.id = nd_week_scores.entry_id AND is_pool_commissioner(np.pool_id))));
-- commit;
