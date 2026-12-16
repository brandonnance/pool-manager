-- Applied to production on 2026-12-16 (snapshot backup_20261216b first).
--
-- Access tightening. Take a database snapshot first. No row is inserted, updated or
-- deleted, and no nd_*, bowl_* or sq_* table, policy or function is touched.
-- Deploy the app code first: the golf edit page must already use the service role, and the
-- March Madness import must already add teams with it.
--
--   1. gp_entries: anon reads only what the public golf page and the row rules need (never
--      participant_email, verified, edit_token or its expiry) and can only insert.
--      authenticated reads everything except edit_token and its expiry. The "any public
--      pool" read rule applies to anon only: a signed-in person reads entries as the
--      owner, an approved pool member, a commissioner or a super admin.
--   2. pool_memberships: through the API, only an org admin of the pool's org (or a super
--      admin) can add a commissioner or change a role, and a membership can never be moved
--      to another person or pool. Commissioners still approve, reject, add and remove.
--   3. pools: only a super admin can move a pool to another org. The trigger fires only when
--      an update names org_id; the app never does.
--   4. bb_teams (shared by every March Madness pool): only a super admin, or the server with
--      the service role, can add, change or delete a team. Reads are unchanged.
--
-- The guards apply to requests made as anon or authenticated. Database triggers and
-- functions that run as their owner (pool creation, join requests) and the service role pass.

begin;
set local lock_timeout = '3s';

-- 1. Golf entries
revoke all on public.gp_entries from anon;
grant select (id, pool_id, user_id, created_by, entry_name, entry_number, participant_name, submitted_at, created_at)
  on public.gp_entries to anon;
grant insert on public.gp_entries to anon;

revoke select on public.gp_entries from authenticated;
grant select (id, pool_id, user_id, created_by, entry_name, entry_number, participant_name, participant_email, verified, submitted_at, created_at)
  on public.gp_entries to authenticated;

alter policy gp_entries_public_select on public.gp_entries to anon;

-- 2. Who can be made a commissioner
create or replace function public.guard_pool_membership_role()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id or new.pool_id is distinct from old.pool_id then
      raise exception 'A membership cannot be moved to another person or pool' using errcode = '42501';
    end if;
    if new.role is not distinct from old.role then
      return new;
    end if;
  elsif new.role = 'member' then
    return new;
  end if;

  if not coalesce(public.is_org_admin((select p.org_id from public.pools p where p.id = new.pool_id)), false) then
    raise exception 'Only an organization admin can choose commissioners' using errcode = '42501';
  end if;
  return new;
end;
$function$;
revoke execute on function public.guard_pool_membership_role() from public, anon, authenticated;

create trigger guard_pool_membership_role
  before insert or update on public.pool_memberships
  for each row execute function public.guard_pool_membership_role();

-- 3. A pool stays in its org
create or replace function public.guard_pool_org()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if current_user in ('anon', 'authenticated')
     and new.org_id is distinct from old.org_id
     and not coalesce(public.is_super_admin(), false) then
    raise exception 'A pool cannot be moved to another organization' using errcode = '42501';
  end if;
  return new;
end;
$function$;
revoke execute on function public.guard_pool_org() from public, anon, authenticated;

create trigger guard_pool_org
  before update of org_id on public.pools
  for each row execute function public.guard_pool_org();

-- 4. The shared team list
alter policy "Admins can insert teams" on public.bb_teams with check (public.is_super_admin());
alter policy "Admins can update teams" on public.bb_teams using (public.is_super_admin());
alter policy "Admins can delete teams" on public.bb_teams using (public.is_super_admin());
alter policy "Admins can insert teams" on public.bb_teams rename to "Super admins can insert teams";
alter policy "Admins can update teams" on public.bb_teams rename to "Super admins can update teams";
alter policy "Admins can delete teams" on public.bb_teams rename to "Super admins can delete teams";

commit;

-- ---------------------------------------------------------------------------
-- Rollback:
--
-- begin;
-- alter policy gp_entries_public_select on public.gp_entries to public;
-- revoke select (id, pool_id, user_id, created_by, entry_name, entry_number, participant_name, submitted_at, created_at)
--   on public.gp_entries from anon;
-- revoke select (id, pool_id, user_id, created_by, entry_name, entry_number, participant_name, participant_email, verified, submitted_at, created_at)
--   on public.gp_entries from authenticated;
-- grant select, insert, update, delete, truncate, references, trigger, maintain on public.gp_entries to anon;
-- grant select on public.gp_entries to authenticated;
-- drop trigger guard_pool_membership_role on public.pool_memberships;
-- drop function public.guard_pool_membership_role();
-- drop trigger guard_pool_org on public.pools;
-- drop function public.guard_pool_org();
-- alter policy "Super admins can insert teams" on public.bb_teams rename to "Admins can insert teams";
-- alter policy "Super admins can update teams" on public.bb_teams rename to "Admins can update teams";
-- alter policy "Super admins can delete teams" on public.bb_teams rename to "Admins can delete teams";
-- alter policy "Admins can insert teams" on public.bb_teams with check (is_super_admin() OR (EXISTS (
--   SELECT 1 FROM org_memberships WHERE org_memberships.user_id = (SELECT auth.uid()) AND org_memberships.role = 'admin')));
-- alter policy "Admins can update teams" on public.bb_teams using (is_super_admin() OR (EXISTS (
--   SELECT 1 FROM org_memberships WHERE org_memberships.user_id = (SELECT auth.uid()) AND org_memberships.role = 'admin')));
-- alter policy "Admins can delete teams" on public.bb_teams using (is_super_admin() OR (EXISTS (
--   SELECT 1 FROM org_memberships WHERE org_memberships.user_id = (SELECT auth.uid()) AND org_memberships.role = 'admin')));
-- commit;
