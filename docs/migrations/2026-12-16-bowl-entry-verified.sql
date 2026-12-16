-- Bowl Buster: the commissioner's "verified" mark on an entry.
-- Adds one column; no row is rewritten (a constant default) and no policy, grant or function changes.
-- bowl_entries has RLS on with no policies, so only the server's admin client reads or writes it.
-- APPLIED to production 2026-12-16 (snapshot backup_20261216a first).
-- Apply BEFORE deploying the code that selects it. The code already running ignores it.
alter table public.bowl_entries add column verified boolean not null default false;

comment on column public.bowl_entries.verified is
  'Commissioner only. Never send it to a player: not on the board, the private link, an email or an image.';

-- To undo (after the code that reads it is gone): alter table public.bowl_entries drop column verified;
