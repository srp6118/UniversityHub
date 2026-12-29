create table public.security_rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null check (action in (
    'account-delete',
    'assistant-chat',
    'assistant-provider',
    'budget-reminder',
    'calendar-sync',
    'moderator-activity',
    'moderator-delete-user',
    'moderator-password-reset',
    'oauth-disconnect',
    'oauth-start',
    'record-presence',
    'workspace-search'
  )),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, action)
);

create index security_rate_limits_updated_at_idx
  on public.security_rate_limits (updated_at);

alter table public.security_rate_limits enable row level security;
revoke all on public.security_rate_limits from public, anon, authenticated;

create function public.consume_security_rate_limit(
  p_user_id uuid,
  p_action text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_count integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'This operation is restricted to trusted server functions.';
  end if;
  if p_user_id is null
    or p_action is null
    or p_limit is null
    or p_window_seconds is null
    or p_action not in (
      'account-delete',
      'assistant-chat',
      'assistant-provider',
      'budget-reminder',
      'calendar-sync',
      'moderator-activity',
      'moderator-delete-user',
      'moderator-password-reset',
      'oauth-disconnect',
      'oauth-start',
      'record-presence',
      'workspace-search'
    )
    or p_limit not between 1 and 200
    or p_window_seconds not between 1 and 86400 then
    raise exception 'Rate-limit arguments are invalid.';
  end if;

  insert into public.security_rate_limits (
    user_id, action, window_started_at, request_count, updated_at
  )
  values (p_user_id, p_action, v_now, 1, v_now)
  on conflict (user_id, action) do update
  set window_started_at = case
        when public.security_rate_limits.window_started_at <=
          v_now - make_interval(secs => p_window_seconds)
          then v_now
        else public.security_rate_limits.window_started_at
      end,
      request_count = case
        when public.security_rate_limits.window_started_at <=
          v_now - make_interval(secs => p_window_seconds)
          then 1
        else public.security_rate_limits.request_count + 1
      end,
      updated_at = v_now
  returning request_count into v_count;

  delete from public.security_rate_limits
  where updated_at < v_now - interval '1 day';

  return v_count <= p_limit;
end;
$$;

revoke all on function public.consume_security_rate_limit(uuid, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_security_rate_limit(uuid, text, integer, integer)
  to service_role;

create table public.security_audit_events (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users (id) on delete set null,
  target_user_id uuid,
  action text not null check (action in (
    'moderator-activity-read',
    'moderator-account-delete',
    'moderator-announcement-create',
    'moderator-announcement-update',
    'moderator-announcement-delete',
    'moderator-delete-user',
    'moderator-password-reset'
  )),
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 2048),
  created_at timestamptz not null default now()
);

create index security_audit_events_actor_created_idx
  on public.security_audit_events (actor_user_id, created_at desc);
create index security_audit_events_target_created_idx
  on public.security_audit_events (target_user_id, created_at desc);

alter table public.security_audit_events enable row level security;
revoke all on public.security_audit_events from public, anon, authenticated;
grant select, insert on public.security_audit_events to service_role;

create function public.audit_shared_announcement_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text;
  v_announcement_id uuid;
begin
  if tg_op = 'INSERT' then
    v_action := 'moderator-announcement-create';
    v_announcement_id := new.id;
  elsif tg_op = 'UPDATE' then
    v_action := 'moderator-announcement-update';
    v_announcement_id := new.id;
  else
    v_action := 'moderator-announcement-delete';
    v_announcement_id := old.id;
  end if;

  insert into public.security_audit_events (actor_user_id, action, details)
  values (
    auth.uid(),
    v_action,
    jsonb_build_object('announcement_id', v_announcement_id)
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.audit_shared_announcement_change()
  from public, anon, authenticated;

create trigger shared_announcements_security_audit
after insert or update or delete on public.shared_announcements
for each row execute function public.audit_shared_announcement_change();

update storage.buckets
set public = false,
    file_size_limit = 26214400
where id = 'university-files';
