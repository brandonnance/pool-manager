-- Goes to production on 2026-12-17, right after the code in the same commit (local backup taken first).
--
-- Change history: who changed what, when, in which pool. Written by the database in the same step
-- as the change, read by the super admin's pages only.
-- Design: docs/superpowers/specs/2026-12-17-change-history-design.md
--
-- No existing row is inserted, updated or deleted (audit_log is empty). No trigger goes on picks,
-- weekly scores, winners or any other table that feeds a score.

begin;
set local lock_timeout = '3s';

-- 1. The table: append-only, and nobody but the database writes it. ---------------------------------

drop policy "Org members can view audit logs" on public.audit_log;
revoke all on public.audit_log from anon, authenticated, service_role;
grant select on public.audit_log to service_role;

-- A line outlives what it is about: ids are plain values, and names are copied at the time.
alter table public.audit_log
  drop constraint audit_log_org_id_fkey,
  drop constraint audit_log_pool_id_fkey,
  alter column entity_id drop not null,
  add column actor_name text,
  add column org_name text,
  add column pool_name text,
  add column row_count integer not null default 1;

comment on table public.audit_log is
  'Change history, written only by record_change(). One row per statement and pool; before/after are arrays of the listed columns, in the same order.';

-- 2. The recorder. -----------------------------------------------------------------------------------

-- Trigger arguments: the columns that count as a change, then the columns kept only to say what the
-- row is. A column in neither list is never recorded, so a new one (or a token) stays out until it
-- is listed. 'user_name' is not a column: it stands for the name of the row's user_id.
create function public.record_change() returns trigger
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
        q.pool_id,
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
      left join lateral (select coalesce(x.display_name, x.email) as name from public.profiles x where x.id = (r.row ->> 'user_id')::uuid) u on true
    ) c
    left join public.organizations o on o.id = c.org_id
    -- What went with a deleted pool or organization (its players, its links) is part of that one deletion
    where tg_op <> 'DELETE' or tg_table_name in ('pools', 'organizations')
      or case when tg_table_name = 'org_memberships' then o.id is not null else c.pool_name is not null end
    group by c.pool_id, c.org_id;
  exception when others then
    raise warning 'record_change: % on % was not recorded (%)', tg_op, tg_table_name, sqlstate;
  end;
  return null;
end $$;

revoke all on function public.record_change() from public, anon, authenticated, service_role;

-- 3. What is recorded. -------------------------------------------------------------------------------

do $$
declare
  t record;
  op text;
begin
  for t in select * from (values
    ('pools',            'insert update delete', 'name status archived_at org_id', 'type'),
    ('organizations',    'insert update delete', 'name', ''),
    ('org_memberships',  'insert update delete', 'role', 'user_name'),
    ('pool_memberships', 'insert update delete', 'role status', 'user_name'),
    ('join_links',       'insert delete',        'expires_at max_uses', ''),
    ('profiles',         'update',               'deactivated_at is_super_admin', 'display_name'),
    ('site_settings',    'update',               'value', 'key'),
    ('sq_pools',         'update',               'numbers_locked reverse_scoring public_slug', ''),
    ('sq_squares',       'insert update delete', 'participant_name verified', 'row_index col_index'),
    ('sq_games',         'insert update delete', 'home_team away_team included status home_score away_score q1_home_score q1_away_score halftime_home_score halftime_away_score q3_home_score q3_away_score', 'game_name'),
    ('bowl_pools',       'update',               'entries_open allow_edits seeds_confirmed playoff_seeds', ''),
    ('bowl_games',       'update',               'included voided home_team away_team espn_event_id', 'name void_reason'),
    ('bowl_entries',     'update delete',        'verified', 'entry_name'),
    ('bowl_entrants',    'update delete',        'name email active confirmation_sent_at', ''),
    ('nd_pools',         'update',               'self_join_enabled allow_midseason_join', ''),
    ('nd_entries',       'insert update delete', 'active email display_name invite_sent_at', '')
  ) v(tab, ops, watched, labels)
  loop
    foreach op in array string_to_array(t.ops, ' ') loop
      execute format('create trigger record_%s after %s on public.%I referencing %s for each statement execute function public.record_change(%L, %L)',
        op, op, t.tab,
        case op when 'insert' then 'new table as new_rows' when 'delete' then 'old table as old_rows' else 'old table as old_rows new table as new_rows' end,
        t.watched, t.labels);
    end loop;
  end loop;
end $$;

commit;

-- ---------------------------------------------------------------------------
-- Stop recording at once, keeping what is recorded (the function goes, and every trigger with it):
--
-- drop function public.record_change() cascade;
--
-- Full rollback (throws the recorded history away):
--
-- begin;
-- drop function public.record_change() cascade;
-- truncate public.audit_log;
-- alter table public.audit_log drop column actor_name, drop column org_name, drop column pool_name, drop column row_count,
--   alter column entity_id set not null,
--   add constraint audit_log_org_id_fkey foreign key (org_id) references public.organizations(id) on delete cascade,
--   add constraint audit_log_pool_id_fkey foreign key (pool_id) references public.pools(id) on delete set null;
-- comment on table public.audit_log is null;
-- grant all on public.audit_log to anon, authenticated, service_role;
-- create policy "Org members can view audit logs" on public.audit_log for select using (org_id in (select user_org_ids() as user_org_ids));
-- commit;
