-- Q-058 / Q-059: count identifier and request bytes toward sync budgets, and
-- keep erased accounts from being restored by a stale token or another device.
-- Additive and backward compatible: existing RPCs keep their names. Manifest
-- paging uses optional arguments with defaults so a no-arg call still works
-- for a small library; clients page when page_truncated is set.

grant create on schema sync, public to sync_owner;

insert into sync.settings (key, value) values
  ('max_item_id_bytes', '200'),
  ('max_device_id_bytes', '100'),
  ('item_row_overhead_bytes', '256'),
  ('conflict_row_overhead_bytes', '192'),
  ('erasure_reject_seconds', '86400'),
  ('manifest_page_limit', '500')
on conflict (key) do nothing;

-- Compact ASCII identifiers. UUID device ids and Prompt Lab prompt ids match.
create or replace function sync.valid_item_id(p_id text) returns boolean
language sql stable set search_path = ''
as $$
  select p_id is not null
     and octet_length(p_id) between 1 and sync.setting('max_item_id_bytes')::integer
     and p_id ~ '^[A-Za-z0-9._:-]+$';
$$;
alter function sync.valid_item_id(text) owner to sync_owner;
revoke all on function sync.valid_item_id(text) from public;

create or replace function sync.valid_device_id(p_id text) returns boolean
language sql stable set search_path = ''
as $$
  select p_id is not null
     and octet_length(p_id) between 1 and sync.setting('max_device_id_bytes')::integer
     and p_id ~ '^[A-Za-z0-9._:-]+$';
$$;
alter function sync.valid_device_id(text) owner to sync_owner;
revoke all on function sync.valid_device_id(text) from public;

do $$ declare c record; begin
  for c in
    select conrelid::regclass as tbl, conname
    from pg_constraint
    where conrelid in ('public.sync_items'::regclass, 'public.sync_conflicts'::regclass)
      and contype = 'c'
      and (
        pg_get_constraintdef(oid) ilike '%char_length(item_id)%'
        or pg_get_constraintdef(oid) ilike '%char_length(device_id)%'
      )
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end $$;

-- Existing rows may still hold pre-grammar ids (spaces, Unicode). Enforce the
-- compact ASCII form on new inserts only, so this migration can apply and
-- those rows stay readable and updatable until they are rewritten.
create or replace function sync.enforce_new_item_identifiers() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if not sync.valid_item_id(new.item_id) then
    raise exception 'invalid item id' using errcode = '22023';
  end if;
  if not sync.valid_device_id(new.device_id) then
    raise exception 'invalid device id' using errcode = '22023';
  end if;
  return new;
end $$;
alter function sync.enforce_new_item_identifiers() owner to sync_owner;
revoke all on function sync.enforce_new_item_identifiers() from public;
drop trigger if exists sync_items_new_identifiers on public.sync_items;
create trigger sync_items_new_identifiers
  before insert on public.sync_items
  for each row execute function sync.enforce_new_item_identifiers();

-- Read and update paths still accept a bounded legacy id so a page that ends
-- on an older row, or a fetch of that row, does not fail.
create or replace function sync.bounded_item_id(p_id text) returns boolean
language sql stable set search_path = ''
as $$
  select p_id is not null
     and octet_length(p_id) between 1 and sync.setting('max_item_id_bytes')::integer;
$$;
alter function sync.bounded_item_id(text) owner to sync_owner;
revoke all on function sync.bounded_item_id(text) from public;

create or replace function sync.item_storage_bytes(p_user_id text, p_kind text, p_item_id text, p_device_id text, p_payload jsonb)
returns bigint language sql stable set search_path = ''
as $$
  select octet_length(coalesce(p_user_id, ''))
       + octet_length(coalesce(p_kind, ''))
       + octet_length(coalesce(p_item_id, ''))
       + octet_length(coalesce(p_device_id, ''))
       + coalesce(octet_length(p_payload::text), 0)
       + sync.setting('item_row_overhead_bytes')::bigint;
$$;
alter function sync.item_storage_bytes(text, text, text, text, jsonb) owner to sync_owner;
revoke all on function sync.item_storage_bytes(text, text, text, text, jsonb) from public;

create or replace function sync.conflict_storage_bytes(p_user_id text, p_kind text, p_item_id text, p_device_id text, p_payload jsonb)
returns bigint language sql stable set search_path = ''
as $$
  select octet_length(coalesce(p_user_id, ''))
       + octet_length(coalesce(p_kind, ''))
       + octet_length(coalesce(p_item_id, ''))
       + octet_length(coalesce(p_device_id, ''))
       + coalesce(octet_length(p_payload::text), 0)
       + sync.setting('conflict_row_overhead_bytes')::bigint;
$$;
alter function sync.conflict_storage_bytes(text, text, text, text, jsonb) owner to sync_owner;
revoke all on function sync.conflict_storage_bytes(text, text, text, text, jsonb) from public;

create or replace function sync.user_stored_bytes(p_uid text) returns bigint
language sql stable set search_path = ''
as $$
  select coalesce((
           select sum(sync.item_storage_bytes(i.user_id, i.kind, i.item_id, i.device_id, i.payload))
           from public.sync_items i where i.user_id = p_uid
         ), 0)
       + coalesce((
           select sum(sync.conflict_storage_bytes(c.user_id, c.kind, c.item_id, c.losing_device_id, c.losing_payload))
           from public.sync_conflicts c where c.user_id = p_uid
         ), 0);
$$;
alter function sync.user_stored_bytes(text) owner to sync_owner;
revoke all on function sync.user_stored_bytes(text) from public;

-- Actual projected JSON bytes of one returned object, plus a small envelope.
create or replace function sync.json_bytes(p jsonb) returns bigint
language sql immutable set search_path = ''
as $$ select coalesce(octet_length(p::text), 0)::bigint $$;
alter function sync.json_bytes(jsonb) owner to sync_owner;
revoke all on function sync.json_bytes(jsonb) from public;

create or replace function sync.row_bytes(p jsonb) returns bigint
language sql immutable set search_path = ''
as $$ select sync.json_bytes(p) + 2 $$;
alter function sync.row_bytes(jsonb) owner to sync_owner;

-- Durable erasure generation. Survives content deletion so a still-valid token
-- or a second device cannot recreate the rows.
create table if not exists sync.erasures (
  user_id text primary key,
  generation bigint not null default 0 check (generation >= 0),
  active boolean not null default false,
  account_deleted boolean not null default false,
  erased_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table sync.erasures owner to sync_owner;
revoke all on sync.erasures from public;
grant select, insert, update, delete on sync.erasures to sync_owner;

create or replace function sync.erasure_state(p_uid text)
returns sync.erasures
language sql stable set search_path = ''
as $$ select * from sync.erasures where user_id = p_uid $$;
alter function sync.erasure_state(text) owner to sync_owner;
revoke all on function sync.erasure_state(text) from public;

create or replace function sync.record_erasure(p_uid text, p_account_deleted boolean) returns bigint
language plpgsql volatile set search_path = ''
as $$
declare gen bigint;
begin
  insert into sync.erasures as e (user_id, generation, active, account_deleted, erased_at, updated_at)
    values (p_uid, 1, true, p_account_deleted, now(), now())
    on conflict (user_id) do update
      set generation = e.generation + 1,
          active = true,
          account_deleted = e.account_deleted or excluded.account_deleted,
          erased_at = now(),
          updated_at = now()
    returning generation into gen;
  return gen;
end $$;
alter function sync.record_erasure(text, boolean) owner to sync_owner;
revoke all on function sync.record_erasure(text, boolean) from public;

-- Shared guards. After a self-erase, status/delete/reenable stay available so
-- every device can adopt the generation. Other RPCs are refused for at least
-- the token lifetime; pushes stay refused until an explicit re-enable.
create or replace function sync.require_caller(p_action text, p_check_enabled boolean default true) returns text
language plpgsql volatile set search_path = ''
as $$
declare uid text := sync.current_user_id(); n integer; lim integer; win timestamptz := date_trunc('minute', now());
  er sync.erasures; reject_for interval;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_check_enabled and sync.setting('enabled') is distinct from 'on' then
    raise exception 'account sync is paused' using errcode = 'PT503';
  end if;
  lim := coalesce(sync.setting(p_action || '_per_minute')::integer, 60);
  insert into sync.rate as r (user_id, action, window_start, calls) values (uid, p_action, win, 1)
    on conflict (user_id, action) do update
      set calls = case when r.window_start = excluded.window_start then r.calls + 1 else 1 end,
          window_start = excluded.window_start
    returning calls into n;
  if n > lim then raise exception 'too many sync requests' using errcode = 'PT429'; end if;
  insert into sync.accounts (user_id) values (uid) on conflict (user_id) do nothing;

  er := sync.erasure_state(uid);
  if er.user_id is not null and er.active then
    if p_action in ('status', 'delete', 'reenable') then
      return uid;
    end if;
    if er.account_deleted then
      raise exception 'synced data for this account was deleted' using errcode = 'PT403';
    end if;
    reject_for := make_interval(secs => coalesce(sync.setting('erasure_reject_seconds')::integer, 86400));
    if er.erased_at is not null and now() < er.erased_at + reject_for then
      raise exception 'synced data for this account was deleted' using errcode = 'PT403';
    end if;
    if p_action = 'push' then
      raise exception 'synced data for this account was deleted' using errcode = 'PT403';
    end if;
  end if;
  return uid;
end $$;
alter function sync.require_caller(text, boolean) owner to sync_owner;

create or replace function sync.user_egress_budget(p_uid text) returns bigint
language plpgsql stable set search_path = ''
as $$
declare cap bigint := sync.setting('max_egress_bytes_per_user_day')::bigint; seen timestamptz; stored bigint;
begin
  select a.first_seen into seen from sync.accounts a where a.user_id = p_uid;
  if seen is null or seen > now() - make_interval(days => sync.setting('new_account_days')::integer) then
    cap := least(cap, sync.setting('max_egress_bytes_new_user_day')::bigint);
  end if;
  stored := sync.user_stored_bytes(p_uid);
  return least(cap, sync.setting('egress_stored_multiplier')::bigint * stored + sync.setting('egress_floor_bytes')::bigint);
end $$;

create or replace function sync.push_impl(uid text, p_device_id text, p_changes jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  change jsonb;
  cur public.sync_items%rowtype;
  results jsonb := '[]'::jsonb;
  c_kind text; c_id text; c_base bigint; c_lamport bigint; c_payload jsonb; c_deleted boolean; c_at timestamptz;
  incoming_wins boolean;
  before_rows bigint; before_live bigint; before_bytes bigint;
  after_rows bigint; after_live bigint; after_bytes bigint;
  touched_conflicts boolean := false;
begin
  if not sync.valid_device_id(p_device_id) then raise exception 'invalid device id' using errcode = '22023'; end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 200 then raise exception 'changes must be an array of at most 200' using errcode = '22023'; end if;
  if octet_length(p_changes::text) > sync.setting('max_request_bytes')::bigint then raise exception 'sync request too large' using errcode = 'PT413'; end if;

  perform pg_advisory_xact_lock(hashtextextended('prompt-lab-sync:' || uid, 0));

  select count(*), count(*) filter (where not deleted) into before_rows, before_live from public.sync_items where user_id = uid;
  before_bytes := sync.user_stored_bytes(uid);

  for change in select * from jsonb_array_elements(p_changes) loop
    if jsonb_typeof(change) <> 'object' then raise exception 'invalid change' using errcode = '22023'; end if;
    c_kind := change ->> 'kind';
    c_id := change ->> 'item_id';
    if c_kind is null or c_kind not in ('prompt', 'structure') then raise exception 'invalid item kind' using errcode = '22023'; end if;
    if not sync.bounded_item_id(c_id) then raise exception 'invalid item id' using errcode = '22023'; end if;
    c_base := coalesce((change ->> 'base_version')::bigint, 0);
    c_lamport := coalesce((change ->> 'lamport')::bigint, 0);
    if c_lamport < 0 or c_lamport > 9007199254740990 then raise exception 'invalid lamport clock' using errcode = '22023'; end if;
    c_deleted := coalesce((change ->> 'deleted')::boolean, false);
    c_payload := case when c_deleted then null else change -> 'payload' end;
    c_at := nullif(change ->> 'client_updated_at', '')::timestamptz;

    select * into cur from public.sync_items
      where user_id = uid and kind = c_kind and item_id = c_id for update;

    if not found then
      if not sync.valid_item_id(c_id) then raise exception 'invalid item id' using errcode = '22023'; end if;
      insert into public.sync_items (user_id, kind, item_id, payload, deleted, version, lamport, device_id, client_updated_at)
        values (uid, c_kind, c_id, c_payload, c_deleted, 1, c_lamport, p_device_id, c_at)
        returning * into cur;
      results := results || jsonb_build_object('kind', c_kind, 'item_id', c_id, 'status', 'applied', 'version', cur.version, 'change_seq', cur.change_seq);
    elsif cur.version = c_base then
      update public.sync_items set payload = c_payload, deleted = c_deleted, version = cur.version + 1,
        lamport = greatest(cur.lamport + 1, c_lamport), device_id = p_device_id, client_updated_at = c_at
        where user_id = uid and kind = c_kind and item_id = c_id returning * into cur;
      results := results || jsonb_build_object('kind', c_kind, 'item_id', c_id, 'status', 'applied', 'version', cur.version, 'change_seq', cur.change_seq);
    elsif cur.payload is not distinct from c_payload and cur.deleted = c_deleted then
      results := results || jsonb_build_object('kind', c_kind, 'item_id', c_id, 'status', 'unchanged', 'version', cur.version, 'change_seq', cur.change_seq);
    else
      touched_conflicts := true;
      incoming_wins := (c_lamport, p_device_id) > (cur.lamport, cur.device_id);
      if incoming_wins then
        insert into public.sync_conflicts (user_id, kind, item_id, losing_payload, losing_deleted, losing_device_id, losing_lamport, winning_version)
          values (uid, c_kind, c_id, cur.payload, cur.deleted, cur.device_id, cur.lamport, cur.version + 1);
        update public.sync_items set payload = c_payload, deleted = c_deleted, version = cur.version + 1,
          lamport = greatest(cur.lamport + 1, c_lamport), device_id = p_device_id, client_updated_at = c_at
          where user_id = uid and kind = c_kind and item_id = c_id returning * into cur;
        results := results || jsonb_build_object('kind', c_kind, 'item_id', c_id, 'status', 'conflict_won', 'version', cur.version, 'change_seq', cur.change_seq);
      else
        insert into public.sync_conflicts (user_id, kind, item_id, losing_payload, losing_deleted, losing_device_id, losing_lamport, winning_version)
          values (uid, c_kind, c_id, c_payload, c_deleted, p_device_id, c_lamport, cur.version);
        results := results || jsonb_build_object('kind', c_kind, 'item_id', c_id, 'status', 'conflict_lost', 'version', cur.version, 'change_seq', cur.change_seq);
      end if;
      delete from public.sync_conflicts c where c.user_id = uid and c.kind = c_kind and c.item_id = c_id
        and c.id not in (select k.id from public.sync_conflicts k where k.user_id = uid and k.kind = c_kind and k.item_id = c_id
                         order by k.id desc limit sync.setting('max_conflicts_per_item')::integer);
    end if;
  end loop;

  if touched_conflicts then
    delete from public.sync_conflicts c where c.user_id = uid and c.id in (
      select s.id from (
        select k.id,
               row_number() over (order by k.id desc) as rn,
               sum(octet_length(coalesce(k.losing_payload::text, ''))) over (order by k.id desc) as running
        from public.sync_conflicts k where k.user_id = uid) s
      where s.rn > sync.setting('max_conflicts_per_user')::integer
         or s.running > sync.setting('max_conflict_bytes_per_user')::bigint);
  end if;

  select count(*), count(*) filter (where not deleted) into after_rows, after_live from public.sync_items where user_id = uid;
  after_bytes := sync.user_stored_bytes(uid);
  if (after_rows > sync.setting('max_rows_per_user')::bigint and after_rows > before_rows)
     or (after_live > sync.setting('max_live_items_per_user')::bigint and after_live > before_live)
     or (after_bytes > sync.setting('max_bytes_per_user')::bigint and after_bytes > before_bytes) then
    raise exception 'account sync storage quota exceeded' using errcode = 'PT413';
  end if;
  if (after_bytes > before_bytes or touched_conflicts)
     and pg_database_size(current_database()) > sync.setting('max_database_bytes')::bigint then
    raise exception 'account sync storage is full' using errcode = 'PT507';
  end if;
  return results;
end $$;

create or replace function sync.pull_impl(uid text, p_cursor bigint, p_limit integer)
returns table (kind text, item_id text, payload jsonb, deleted boolean, version bigint, lamport bigint, device_id text, change_seq bigint, page_truncated boolean)
language plpgsql
set search_path = ''
as $$
declare r record; total bigint := 0; cap bigint := sync.setting('max_response_bytes')::bigint; have boolean := false;
begin
  for r in
    with horizon as (
      select pg_snapshot_xmin(pg_current_snapshot()) as xmin
    ),
    ordered as (
      select i.kind, i.item_id, i.payload, i.deleted, i.version, i.lamport, i.device_id, i.change_seq,
             sync.json_bytes(jsonb_build_object(
               'kind', i.kind, 'item_id', i.item_id, 'payload', i.payload, 'deleted', i.deleted,
               'version', i.version, 'lamport', i.lamport, 'device_id', i.device_id,
               'change_seq', i.change_seq, 'page_truncated', false
             )) as sz,
             (i.write_xid < h.xmin) as safe
      from public.sync_items i
      cross join horizon h
      where i.user_id = uid
        and i.change_seq > coalesce(p_cursor, 0)
      order by i.change_seq
      limit least(greatest(coalesce(p_limit, 500), 1), 1000)
    )
    select o.kind, o.item_id, o.payload, o.deleted, o.version, o.lamport, o.device_id, o.change_seq, o.sz
    from ordered o
    where o.safe
      and not exists (
        select 1 from ordered earlier
        where earlier.change_seq <= o.change_seq
          and earlier.safe is not true
      )
    order by o.change_seq
  loop
    if have and total + r.sz > cap then
      page_truncated := true;
      return next;
      have := false;
      exit;
    end if;
    if have then return next; end if;
    total := total + r.sz;
    kind := r.kind; item_id := r.item_id; payload := r.payload; deleted := r.deleted;
    version := r.version; lamport := r.lamport; device_id := r.device_id; change_seq := r.change_seq;
    page_truncated := false; have := true;
  end loop;
  if have then return next; end if;
  perform sync.charge_egress(uid, total);
end $$;

drop function if exists public.sync_manifest();
drop function if exists sync.manifest_impl(text);

create or replace function sync.manifest_impl(uid text, p_after_kind text, p_after_id text, p_limit integer)
returns table (kind text, item_id text, version bigint, deleted boolean, page_truncated boolean)
language plpgsql set search_path = ''
as $$
#variable_conflict use_column
declare r record; total bigint := 0; cap bigint := sync.setting('max_response_bytes')::bigint;
  lim integer := least(greatest(coalesce(p_limit, sync.setting('manifest_page_limit')::integer), 1), 1000);
  have boolean := false; n integer := 0;
begin
  if p_after_kind is not null and p_after_kind not in ('prompt', 'structure') then
    raise exception 'invalid item kind' using errcode = '22023';
  end if;
  if p_after_id is not null and not sync.bounded_item_id(p_after_id) then
    raise exception 'invalid item id' using errcode = '22023';
  end if;
  for r in
    select i.kind, i.item_id, i.version, i.deleted,
           sync.json_bytes(jsonb_build_object(
             'kind', i.kind, 'item_id', i.item_id, 'version', i.version, 'deleted', i.deleted, 'page_truncated', false
           )) as sz
    from public.sync_items i
    where i.user_id = uid
      and (
        p_after_kind is null
        or (i.kind, i.item_id) > (p_after_kind, p_after_id)
      )
    order by i.kind, i.item_id
    limit lim + 1
  loop
    n := n + 1;
    if have and (n > lim or total + r.sz > cap) then
      page_truncated := true;
      return next;
      have := false;
      exit;
    end if;
    if have then return next; end if;
    total := total + r.sz;
    kind := r.kind; item_id := r.item_id; version := r.version; deleted := r.deleted;
    page_truncated := false; have := true;
  end loop;
  if have then return next; end if;
  perform sync.charge_egress(uid, total);
end $$;
alter function sync.manifest_impl(text, text, text, integer) owner to sync_owner;
revoke all on function sync.manifest_impl(text, text, text, integer) from public, anon, authenticated;
grant execute on function sync.manifest_impl(text, text, text, integer) to sync_owner;

create or replace function public.sync_manifest(p_after_kind text default null, p_after_id text default null, p_limit integer default 500)
returns table (kind text, item_id text, version bigint, deleted boolean, page_truncated boolean)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare uid text := sync.require_caller('pull'); buf jsonb;
begin
  begin
    select coalesce(jsonb_agg(to_jsonb(t) - 'ordinality' order by t.ordinality), '[]'::jsonb) into buf
      from sync.manifest_impl(uid, p_after_kind, p_after_id, p_limit) with ordinality as t;
  exception when others then
    perform sync.refusal(sqlstate, sqlerrm);
    return;
  end;
  return query select * from jsonb_to_recordset(buf) as x(kind text, item_id text, version bigint, deleted boolean, page_truncated boolean);
end $$;
alter function public.sync_manifest(text, text, integer) owner to sync_owner;
revoke all on function public.sync_manifest(text, text, integer) from public, anon, authenticated;
grant execute on function public.sync_manifest(text, text, integer) to authenticated;

create or replace function sync.fetch_impl(uid text, p_keys jsonb)
returns table (kind text, item_id text, payload jsonb, deleted boolean, version bigint, lamport bigint, device_id text, change_seq bigint)
language plpgsql set search_path = ''
as $$
declare r record; total bigint := 0; cap bigint := sync.setting('max_response_bytes')::bigint; key jsonb;
begin
  if p_keys is null or jsonb_typeof(p_keys) <> 'array' or jsonb_array_length(p_keys) > 500 then
    raise exception 'keys must be an array of at most 500' using errcode = '22023';
  end if;
  if octet_length(p_keys::text) > sync.setting('max_request_bytes')::bigint then
    raise exception 'sync request too large' using errcode = 'PT413';
  end if;
  for key in select * from jsonb_array_elements(p_keys) loop
    if jsonb_typeof(key) <> 'object' then raise exception 'invalid fetch key' using errcode = '22023'; end if;
    if (select count(*) from jsonb_object_keys(key)) <> 2
       or not (key ? 'kind' and key ? 'item_id') then
      raise exception 'invalid fetch key' using errcode = '22023';
    end if;
    if jsonb_typeof(key -> 'kind') <> 'string' or jsonb_typeof(key -> 'item_id') <> 'string' then
      raise exception 'invalid fetch key' using errcode = '22023';
    end if;
    if (key ->> 'kind') not in ('prompt', 'structure') or not sync.bounded_item_id(key ->> 'item_id') then
      raise exception 'invalid fetch key' using errcode = '22023';
    end if;
  end loop;
  for r in
    select distinct on (i.change_seq) i.kind, i.item_id, i.payload, i.deleted, i.version, i.lamport, i.device_id, i.change_seq,
           sync.json_bytes(jsonb_build_object(
             'kind', i.kind, 'item_id', i.item_id, 'payload', i.payload, 'deleted', i.deleted,
             'version', i.version, 'lamport', i.lamport, 'device_id', i.device_id, 'change_seq', i.change_seq
           )) as sz
    from public.sync_items i
    join jsonb_to_recordset(p_keys) as k(kind text, item_id text) on k.kind = i.kind and k.item_id = i.item_id
    where i.user_id = uid
    order by i.change_seq
  loop
    exit when total > 0 and total + r.sz > cap;
    total := total + r.sz;
    kind := r.kind; item_id := r.item_id; payload := r.payload; deleted := r.deleted;
    version := r.version; lamport := r.lamport; device_id := r.device_id; change_seq := r.change_seq;
    return next;
  end loop;
  perform sync.charge_egress(uid, total);
end $$;

create or replace function sync.list_conflicts_impl(uid text, p_limit integer)
returns table (id bigint, kind text, item_id text, losing_payload jsonb, losing_deleted boolean, created_at timestamptz)
language plpgsql set search_path = ''
as $$
declare r record; total bigint := 0; cap bigint := sync.setting('max_response_bytes')::bigint;
begin
  for r in
    select c.id, c.kind, c.item_id, c.losing_payload, c.losing_deleted, c.created_at,
           sync.json_bytes(jsonb_build_object(
             'id', c.id, 'kind', c.kind, 'item_id', c.item_id, 'losing_payload', c.losing_payload,
             'losing_deleted', c.losing_deleted, 'created_at', c.created_at
           )) as sz
    from public.sync_conflicts c
    where c.user_id = uid and c.resolved_at is null
    order by c.id desc
    limit least(greatest(coalesce(p_limit, 100), 1), 200)
  loop
    exit when total > 0 and total + r.sz > cap;
    total := total + r.sz;
    id := r.id; kind := r.kind; item_id := r.item_id; losing_payload := r.losing_payload;
    losing_deleted := r.losing_deleted; created_at := r.created_at;
    return next;
  end loop;
  perform sync.charge_egress(uid, total);
end $$;

create or replace function public.sync_status()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare uid text := sync.require_caller('status', false); r bigint; l bigint; b bigint; cb bigint; eg bigint; pe bigint; er sync.erasures;
begin
  select count(*), count(*) filter (where not deleted) into r, l from public.sync_items where user_id = uid;
  b := sync.user_stored_bytes(uid);
  select coalesce(sum(octet_length(losing_payload::text)), 0) into cb from public.sync_conflicts where user_id = uid;
  select case when e.day = (now() at time zone 'utc')::date then e.bytes else 0 end into eg from sync.egress e where e.user_id = uid;
  select case when e.day = (now() at time zone 'utc')::date then e.bytes else 0 end into pe from sync.egress e where e.user_id = '*';
  er := sync.erasure_state(uid);
  return jsonb_build_object('enabled', sync.setting('enabled') = 'on', 'rows', r, 'live_items', l, 'bytes', b,
    'conflict_bytes', cb, 'egress_bytes_today', coalesce(eg, 0),
    'max_rows', sync.setting('max_rows_per_user')::bigint, 'max_live_items', sync.setting('max_live_items_per_user')::bigint,
    'max_bytes', sync.setting('max_bytes_per_user')::bigint,
    'max_conflict_bytes', sync.setting('max_conflict_bytes_per_user')::bigint,
    'max_egress_bytes_per_day', sync.user_egress_budget(uid),
    'project_download_budget_low', coalesce(pe, 0) * 100 >= sync.setting('max_egress_bytes_per_day')::bigint * sync.setting('project_egress_warn_pct')::bigint,
    'erasure_generation', coalesce(er.generation, 0),
    'erasure_active', coalesce(er.active, false),
    'account_deleted', coalesce(er.account_deleted, false));
end $$;

create or replace function public.sync_delete_my_data()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare uid text := sync.require_caller('delete', false); n_items bigint; n_conflicts bigint; n_today integer; gen bigint;
  day_start timestamptz := (date_trunc('day', now() at time zone 'utc')) at time zone 'utc';
begin
  insert into sync.rate as r (user_id, action, window_start, calls) values (uid, 'delete_day', day_start, 1)
    on conflict (user_id, action) do update
      set calls = case when r.window_start = excluded.window_start then r.calls + 1 else 1 end,
          window_start = excluded.window_start
    returning calls into n_today;
  begin
    if n_today > coalesce(sync.setting('delete_per_day')::integer, 10) then
      raise exception 'too many delete requests today' using errcode = 'PT429';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('prompt-lab-sync:' || uid, 0));
    delete from public.sync_items where user_id = uid; get diagnostics n_items = row_count;
    delete from public.sync_conflicts where user_id = uid; get diagnostics n_conflicts = row_count;
    gen := sync.record_erasure(uid, false);
    return jsonb_build_object('items', n_items, 'conflicts', n_conflicts, 'erasure_generation', gen);
  exception when others then
    return sync.refusal(sqlstate, sqlerrm);
  end;
end $$;
revoke all on function public.sync_delete_my_data() from public, anon, authenticated;
grant execute on function public.sync_delete_my_data() to authenticated;

create or replace function public.sync_admin_delete_user(p_user_id text)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare n_items bigint; n_conflicts bigint; gen bigint;
begin
  if coalesce(p_user_id, '') !~ '^user_[A-Za-z0-9]{1,64}$' then raise exception 'invalid user id' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('prompt-lab-sync:' || p_user_id, 0));
  delete from public.sync_items where user_id = p_user_id; get diagnostics n_items = row_count;
  delete from public.sync_conflicts where user_id = p_user_id; get diagnostics n_conflicts = row_count;
  delete from sync.rate where user_id = p_user_id;
  delete from sync.egress where user_id = p_user_id;
  delete from sync.accounts where user_id = p_user_id;
  gen := sync.record_erasure(p_user_id, true);
  return jsonb_build_object('items', n_items, 'conflicts', n_conflicts, 'erasure_generation', gen);
end $$;

create or replace function public.sync_reenable()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare uid text := sync.require_caller('reenable', false); er sync.erasures; gen bigint;
begin
  begin
    perform pg_advisory_xact_lock(hashtextextended('prompt-lab-sync:' || uid, 0));
    er := sync.erasure_state(uid);
    if er.user_id is null or not er.active then
      return jsonb_build_object('erasure_generation', coalesce(er.generation, 0), 'erasure_active', false);
    end if;
    if er.account_deleted then
      raise exception 'synced data for this account was deleted' using errcode = 'PT403';
    end if;
    update sync.erasures
      set active = false, generation = generation + 1, updated_at = now()
      where user_id = uid
      returning generation into gen;
    return jsonb_build_object('erasure_generation', gen, 'erasure_active', false);
  exception when others then
    return sync.refusal(sqlstate, sqlerrm);
  end;
end $$;
alter function public.sync_reenable() owner to sync_owner;
revoke all on function public.sync_reenable() from public, anon, authenticated;
grant execute on function public.sync_reenable() to authenticated;

grant execute on function sync.valid_item_id(text), sync.valid_device_id(text),
  sync.bounded_item_id(text), sync.enforce_new_item_identifiers(),
  sync.item_storage_bytes(text, text, text, text, jsonb),
  sync.conflict_storage_bytes(text, text, text, text, jsonb),
  sync.user_stored_bytes(text), sync.json_bytes(jsonb),
  sync.erasure_state(text), sync.record_erasure(text, boolean) to sync_owner;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema sync to service_role;
    grant select, insert, update, delete on sync.erasures to service_role;
    grant execute on function public.sync_admin_delete_user(text) to service_role;
    grant execute on function sync.record_erasure(text, boolean) to service_role;
  end if;
end $$;

revoke create on schema sync, public from sync_owner;
