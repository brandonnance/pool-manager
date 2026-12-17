-- In production since 2026-12-17, before the code in the same commit (local backup taken first).
--
-- Deleting an account, for the super admin: what keeps an account, the deletion itself, and its
-- line in the change history.
-- Design: docs/superpowers/specs/2026-12-17-delete-account-design.md
--
-- No existing row is inserted, updated or deleted.

begin;
set local lock_timeout = '3s';

-- 1. What keeps an account. The one rule: the Users screen says it in words, delete_account() refuses on it.

-- No row for an account: nothing is attached to it and it can be deleted. Several of these would stop
-- the deletion by themselves (a foreign key), but an entry in the blind draw would go with the account.
create function public.account_holds(p_user_id uuid default null)
returns table (user_id uuid, kind text, name text)
language sql stable security definer set search_path = ''
as $$
  select h.user_id, h.kind, h.name
  from (
    select p.id as user_id, 'super_admin' as kind, null::text as name from public.profiles p where p.is_super_admin
    union
    select m.user_id, 'runs', o.name from public.org_memberships m join public.organizations o on o.id = m.org_id where m.role = 'admin'
    union
    select m.user_id, 'runs', p.name from public.pool_memberships m join public.pools p on p.id = m.pool_id where m.role = 'commissioner' and m.status = 'approved'
    union
    select p.created_by, 'ran', p.name from public.pools p
    union
    select j.created_by, 'ran', p.name from public.join_links j join public.pools p on p.id = j.pool_id
    union
    select m.approved_by, 'ran', p.name from public.pool_memberships m join public.pools p on p.id = m.pool_id where m.approved_by <> m.user_id
    union
    select s.updated_by, 'settings', null from public.site_settings s
    union
    select e.user_id, 'entry', p.name from public.mm_entries e join public.mm_pools x on x.id = e.mm_pool_id join public.pools p on p.id = x.pool_id
    union
    select e.user_id, 'entry', p.name from public.gp_entries e join public.pools p on p.id = e.pool_id
    union
    select e.created_by, 'entry', p.name from public.gp_entries e join public.pools p on p.id = e.pool_id
    union
    select e.user_id, 'entry', p.name from public.bb_entries e join public.pools p on p.id = e.pool_id
    union
    select q.user_id, 'entry', p.name from public.sq_squares q join public.sq_pools x on x.id = q.sq_pool_id join public.pools p on p.id = x.pool_id
  ) h
  where h.user_id is not null and (p_user_id is null or h.user_id = p_user_id)
$$;

-- 2. The deletion: all of it or none of it. -----------------------------------------------------------

create function public.delete_account(p_user_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
begin
  -- Nothing can be attached to the account from here on: a new row that names it waits for this lock
  perform 1 from auth.users u where u.id = p_user_id for update;
  if not found then return 'gone'; end if;
  perform 1 from public.profiles p where p.id = p_user_id for update;

  if exists (select 1 from public.account_holds(p_user_id)) then return 'holds'; end if;

  -- The profile by itself first, so the change history records it (it leaves out what a deletion takes along)
  delete from public.profiles p where p.id = p_user_id;
  delete from auth.users u where u.id = p_user_id;
  return 'deleted';
end $$;

-- The site's server only, after its own super admin check
revoke all on function public.account_holds(uuid), public.delete_account(uuid) from public, anon, authenticated;
grant execute on function public.account_holds(uuid), public.delete_account(uuid) to service_role;

-- 3. The change history records it. The recorder is the same as before but for two things in its last
--    condition: a deleted profile, which is in no pool, is no longer left out ('profiles'), and a
--    membership that went with a deleted account is (person_gone). ---------------------------------------

create or replace function public.record_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  watched constant text[] := string_to_array(tg_argv[0], ' ');
  kept constant text[] := watched || string_to_array(tg_argv[1], ' ');
  acting uuid;
  changed jsonb;
begin
  -- Made by another trigger (the membership a new pool gets): part of a change that is already recorded
  if pg_trigger_depth() > 1 then return null; end if;

  -- Whatever goes wrong in here, the change itself is kept
  begin
    acting := auth.uid();
    -- The site's server writes with the service key, which is nobody: it says who it is acting for.
    -- From any other caller that header means nothing.
    if acting is null and nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role' = 'service_role' then
      acting := nullif(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-acting-user', '')::uuid;
    end if;
    -- Nobody: a score from ESPN, or a player on their private link
    if acting is null then return null; end if;

    if tg_op = 'INSERT' then
      select jsonb_agg(jsonb_build_object('a', to_jsonb(n))) into changed from new_rows n;
    elsif tg_op = 'DELETE' then
      select jsonb_agg(jsonb_build_object('b', to_jsonb(o))) into changed from old_rows o;
    else
      select jsonb_agg(jsonb_build_object('b', o.r, 'a', n.r)) into changed
      from (select to_jsonb(x) r from old_rows x) o
      join (select to_jsonb(x) r from new_rows x) n on coalesce(o.r ->> 'id', o.r ->> 'key') = coalesce(n.r ->> 'id', n.r ->> 'key')
      where exists (select 1 from unnest(watched) c where o.r -> c is distinct from n.r -> c);
    end if;
    if changed is null then return null; end if;

    insert into public.audit_log
      (actor_user_id, actor_name, action, entity_table, entity_id, org_id, org_name, pool_id, pool_name, before, after, row_count)
    select
      acting,
      (select coalesce(p.display_name, p.email) from public.profiles p where p.id = acting),
      lower(tg_op), tg_table_name,
      case when count(*) = 1 then (min(c.id))::uuid end,
      c.org_id, coalesce(min(o.name), min(c.org_name)),
      c.pool_id, coalesce(min(c.pool_name), min(c.own_name)),
      jsonb_agg(c.b order by c.n) filter (where c.b is not null and c.n <= 100),
      jsonb_agg(c.a order by c.n) filter (where c.a is not null and c.n <= 100),
      count(*)
    from (
      select
        row_number() over (partition by q.pool_id order by e.n) as n, r.row ->> 'id' as id, p.name as pool_name,
        case when tg_table_name = 'pools' then r.row ->> 'name' end as own_name,
        case when tg_table_name = 'organizations' then r.row ->> 'name' end as org_name,
        q.pool_id, r.row ->> 'user_id' is not null and u.id is null as person_gone,
        coalesce(case when tg_table_name = 'organizations' then r.row ->> 'id' end, r.row ->> 'org_id', p.org_id::text)::uuid as org_id,
        (select jsonb_object_agg(k, case when k = 'user_name' then to_jsonb(u.name) else e.v -> 'b' -> k end) from unnest(kept) k where e.v ? 'b') as b,
        (select jsonb_object_agg(k, case when k = 'user_name' then to_jsonb(u.name) else e.v -> 'a' -> k end) from unnest(kept) k where e.v ? 'a') as a
      from jsonb_array_elements(changed) with ordinality e(v, n)
      cross join lateral (select coalesce(e.v -> 'a', e.v -> 'b') as row) r
      cross join lateral (select coalesce(
        (case when tg_table_name = 'pools' then r.row ->> 'id' else r.row ->> 'pool_id' end)::uuid,
        (select s.pool_id from public.sq_pools s where s.id = (r.row ->> 'sq_pool_id')::uuid),
        (select s.pool_id from public.bowl_pools s where s.id = (r.row ->> 'bowl_pool_id')::uuid),
        (select s.pool_id from public.nd_pools s where s.id = (r.row ->> 'nd_pool_id')::uuid)) as pool_id) q
      left join public.pools p on p.id = q.pool_id
      left join lateral (select x.id, coalesce(x.display_name, x.email) as name from public.profiles x where x.id = (r.row ->> 'user_id')::uuid) u on true
    ) c
    left join public.organizations o on o.id = c.org_id
    -- What went with a deleted pool, organization or account (its players, its links, its memberships) is part of that one deletion
    where tg_op <> 'DELETE' or tg_table_name in ('pools', 'organizations', 'profiles')
      or not c.person_gone and case when tg_table_name = 'org_memberships' then o.id is not null else c.pool_name is not null end
    group by c.pool_id, c.org_id;
  exception when others then
    raise warning 'record_change: % on % was not recorded (%)', tg_op, tg_table_name, sqlstate;
  end;
  return null;
end $$;

create trigger record_delete after delete on public.profiles referencing old table as old_rows
  for each statement execute function public.record_change('deactivated_at is_super_admin', 'display_name');

commit;

-- ---------------------------------------------------------------------------
-- Rollback (the recorder can stay as it is: with no deleted accounts it records what it did before):
--
-- begin;
-- drop trigger record_delete on public.profiles;
-- drop function public.delete_account(uuid);
-- drop function public.account_holds(uuid);
-- commit;
