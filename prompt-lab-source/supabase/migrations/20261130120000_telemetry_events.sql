-- Prompt Lab usage telemetry. Not applied by CI or by agents.
--
-- Dave runs this once in the promptlab-sync SQL editor (Supabase dashboard,
-- project promptlab-sync). It does not enable collection. Collection stays off
-- until PROMPTLAB_TELEMETRY_ENABLED is set on the Vercel project.
--
-- The hosted API inserts and deletes with SUPABASE_SECRET_KEY (service role).
-- anon and authenticated have no privileges. Do not grant them, and do not put
-- the service key in a VITE_ variable.
--
-- A row is: random install id, event name, shell, version, optional coarse
-- country (ISO code from Vercel's x-vercel-ip-country), the UTC day, and the
-- deployment partition (promptlab for production, promptlab-preview, and so
-- on — the same key Redis already uses). No prompt text, no email, no
-- session id, no IP address.
-- Rows older than 90 days are deleted by the API after each insert. The
-- function below is the same rule, for a manual or scheduled run.

create table if not exists public.telemetry_events (
  id bigint generated always as identity primary key,
  install_id text not null,
  event_name text not null,
  shell text not null,
  app_version text not null,
  country text,
  day date not null,
  environment text not null,
  constraint telemetry_events_install_id_check check (install_id ~ '^[A-Za-z0-9_-]{8,120}$'),
  constraint telemetry_events_event_name_check check (event_name ~ '^[a-z0-9._]{1,64}$'),
  constraint telemetry_events_shell_check check (shell in ('extension', 'web', 'desktop', 'server')),
  constraint telemetry_events_version_check check (char_length(app_version) between 1 and 32),
  constraint telemetry_events_country_check check (country is null or country ~ '^[A-Z]{2}$'),
  constraint telemetry_events_environment_check check (environment ~ '^[a-z0-9-]{1,80}$')
);

create index if not exists telemetry_events_day_idx on public.telemetry_events (day);
create index if not exists telemetry_events_environment_day_idx on public.telemetry_events (environment, day);
create index if not exists telemetry_events_environment_id_idx on public.telemetry_events (environment, id);
create index if not exists telemetry_events_install_day_idx on public.telemetry_events (install_id, day);

alter table public.telemetry_events enable row level security;
alter table public.telemetry_events force row level security;

revoke all on table public.telemetry_events from public, anon, authenticated;
revoke all on sequence public.telemetry_events_id_seq from public, anon, authenticated;
grant select, insert, delete on table public.telemetry_events to service_role;
grant usage, select on sequence public.telemetry_events_id_seq to service_role;

create or replace function public.telemetry_purge_expired()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted integer;
begin
  delete from public.telemetry_events
  where day < ((timezone('utc', now()))::date - 90);
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

revoke all on function public.telemetry_purge_expired() from public, anon, authenticated;
grant execute on function public.telemetry_purge_expired() to service_role;
