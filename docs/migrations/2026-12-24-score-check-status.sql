-- Score checks: one visitor at a time asks ESPN about a Desperation week, and a check that failed is
-- remembered, so the super admin's home page can say so.
--
-- nd_weeks.sync_claimed_at   when a visit last took the week's turn to ask ESPN (lib/desperation/server.ts, claimSync)
-- nd_weeks.sync_failed_at    when the week's last check failed; null once one works
-- sq_pools.scores_failed_at  the same for a Squares pool (lib/squares/refresh-scores.ts, markFailed)
--
-- Times only, no error text: both tables can be read with the public key.
-- Adds three empty columns and changes no row. Run it BEFORE the code that reads them goes live: without
-- scores_failed_at the Squares refresh cannot read its pool.
begin;

alter table public.nd_weeks
  add column if not exists sync_claimed_at timestamptz,
  add column if not exists sync_failed_at timestamptz;

alter table public.sq_pools
  add column if not exists scores_failed_at timestamptz;

commit;

-- Rollback (code first, then this):
--   begin;
--   alter table public.nd_weeks drop column sync_claimed_at, drop column sync_failed_at;
--   alter table public.sq_pools drop column scores_failed_at;
--   commit;
