create table public.opportunity_sources (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('greenhouse', 'lever', 'ashby')),
  board_slug text not null check (board_slug ~ '^[A-Za-z0-9._-]{1,120}$'),
  board_region text not null default 'global' check (board_region in ('global', 'eu')),
  employer_name text not null check (length(btrim(employer_name)) between 1 and 120),
  industry text,
  board_url text not null,
  enabled boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  next_refresh_at timestamptz,
  consecutive_failures integer not null default 0 check (consecutive_failures >= 0),
  unique (provider, board_region, board_slug)
);

create table public.opportunities (
  id uuid primary key default gen_random_uuid(),
  employer_name text not null check (length(btrim(employer_name)) between 1 and 160),
  title text not null check (length(btrim(title)) between 1 and 240),
  industry text,
  opportunity_type text not null default 'unknown' check (opportunity_type in (
    'spring_week', 'summer_internship', 'industrial_placement',
    'year_in_industry', 'graduate_scheme', 'degree_apprenticeship',
    'apprenticeship',
    'insight_programme', 'work_shadowing', 'part_time',
    'research_placement', 'virtual_work_experience', 'volunteering',
    'career_event', 'internship', 'other', 'unknown'
  )),
  location text,
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  work_arrangement text not null default 'unknown' check (work_arrangement in ('remote', 'hybrid', 'on_site', 'unknown')),
  application_deadline date,
  compensation_text text,
  salary_min_gbp numeric(12, 2) check (salary_min_gbp is null or salary_min_gbp >= 0),
  salary_max_gbp numeric(12, 2) check (salary_max_gbp is null or salary_max_gbp >= 0),
  paid boolean,
  duration text,
  eligible_study_years text[] not null default '{}',
  degree_subjects text[] not null default '{}',
  degree_requirements text,
  description text,
  official_url text not null,
  canonical_url text not null unique,
  source_name text not null,
  source_url text not null,
  source_id uuid references public.opportunity_sources(id) on delete set null,
  source_external_id text,
  source_published_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_verified_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open', 'closed', 'expired', 'withdrawn')),
  review_status text not null default 'approved' check (review_status in ('approved', 'questionable', 'removed')),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (salary_max_gbp is null or salary_min_gbp is null or salary_max_gbp >= salary_min_gbp)
);

create table public.opportunity_source_listings (
  source_id uuid not null references public.opportunity_sources(id) on delete cascade,
  external_id text not null,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  source_url text not null,
  listing_status text not null default 'open' check (listing_status in ('open', 'closed', 'expired', 'withdrawn')),
  source_updated_at timestamptz,
  verified_at timestamptz not null default now(),
  primary key (source_id, external_id)
);

create table public.opportunity_source_runs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.opportunity_sources(id) on delete cascade,
  status text not null check (status in ('running', 'succeeded', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  discovered_count integer not null default 0 check (discovered_count >= 0),
  inserted_count integer not null default 0 check (inserted_count >= 0),
  updated_count integer not null default 0 check (updated_count >= 0),
  failure_code text,
  failure_message text
);

create table public.opportunity_user_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  saved boolean not null default true,
  dismissed boolean not null default false,
  calendar_reminder_enabled boolean not null default false,
  application_status text not null default 'saved' check (application_status in (
    'saved', 'planning', 'started', 'applied', 'assessment', 'interview',
    'offer', 'unsuccessful', 'withdrawn'
  )),
  notes text check (notes is null or length(notes) <= 5000),
  applied_at timestamptz,
  next_action_at date,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (user_id, opportunity_id)
);

create table public.opportunity_saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  filters jsonb not null default '{}'::jsonb check (
    jsonb_typeof(filters) = 'object' and pg_column_size(filters) <= 4096
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name),
  unique (user_id, id)
);

create table public.opportunity_alert_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  saved_search_id uuid not null,
  enabled boolean not null default false,
  frequency text not null default 'off' check (frequency in (
    'hourly', 'daily', 'every_2_days', 'every_3_days', 'weekly',
    'every_2_weeks', 'monthly', 'off'
  )),
  new_opportunities_only boolean not null default true,
  deadline_reminders boolean not null default false,
  delivery_time time not null default '09:00',
  timezone text not null default 'Europe/London' check (length(timezone) <= 100),
  last_sent_at timestamptz,
  last_checked_at timestamptz,
  next_delivery_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, saved_search_id),
  foreign key (user_id, saved_search_id)
    references public.opportunity_saved_searches(user_id, id) on delete cascade,
  check (not enabled or frequency <> 'off')
);

create table public.opportunity_email_deliveries (
  id uuid primary key default gen_random_uuid(),
  preference_id uuid not null references public.opportunity_alert_preferences(id) on delete cascade,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  delivery_kind text not null check (delivery_kind in ('new_opportunity', 'deadline_reminder', 'digest')),
  event_key text not null,
  email_batch_key text,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_attempt_at timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (preference_id, delivery_kind, event_key)
);

create table public.opportunity_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  source_id uuid references public.opportunity_sources(id) on delete set null,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);

create table public.opportunity_email_budget_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  batch_key text not null,
  created_at timestamptz not null default now(),
  unique (user_id, batch_key)
);

create index opportunity_email_budget_created_idx
  on public.opportunity_email_budget_reservations (created_at);

create index opportunities_open_recent_idx
  on public.opportunities (first_seen_at desc)
  where status = 'open' and review_status = 'approved';
create index opportunities_deadline_idx
  on public.opportunities (application_deadline)
  where status = 'open' and review_status = 'approved';
create index opportunity_user_records_user_status_idx
  on public.opportunity_user_records (user_id, application_status);
create index opportunity_saved_searches_user_idx
  on public.opportunity_saved_searches (user_id, updated_at desc);
create index opportunity_source_runs_source_started_idx
  on public.opportunity_source_runs (source_id, started_at desc);
create index opportunity_email_deliveries_pending_idx
  on public.opportunity_email_deliveries (next_attempt_at)
  where status in ('pending', 'sending', 'failed');
create index opportunity_email_deliveries_status_created_idx
  on public.opportunity_email_deliveries (status, created_at desc);

alter table public.opportunities enable row level security;
alter table public.opportunity_user_records enable row level security;
alter table public.opportunity_saved_searches enable row level security;
alter table public.opportunity_alert_preferences enable row level security;
alter table public.opportunity_sources enable row level security;
alter table public.opportunity_source_listings enable row level security;
alter table public.opportunity_source_runs enable row level security;
alter table public.opportunity_email_deliveries enable row level security;
alter table public.opportunity_audit_log enable row level security;
alter table public.opportunity_email_budget_reservations enable row level security;

create or replace function public.current_user_has_opportunity_record(p_opportunity_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select exists (
    select 1
    from public.opportunity_user_records r
    where r.opportunity_id = p_opportunity_id
      and r.user_id = (select auth.uid())
  );
$$;

revoke all on function public.current_user_has_opportunity_record(uuid) from public, anon, authenticated;
grant execute on function public.current_user_has_opportunity_record(uuid) to anon, authenticated, service_role;

create policy "Approved open opportunities are public"
  on public.opportunities for select to anon, authenticated
  using (
    (status = 'open' and review_status = 'approved')
    or public.current_user_has_opportunity_record(id)
  );

create policy "Users manage their own opportunity records"
  on public.opportunity_user_records for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage their own saved searches"
  on public.opportunity_saved_searches for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage their own alert preferences"
  on public.opportunity_alert_preferences for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.opportunity_saved_searches s
      where s.id = saved_search_id and s.user_id = (select auth.uid())
    )
  );

grant select on public.opportunities to anon, authenticated;
grant select, insert, update, delete on public.opportunity_user_records to authenticated;
grant select, insert, update, delete on public.opportunity_saved_searches to authenticated;
grant select, insert, delete on public.opportunity_alert_preferences to authenticated;
grant update (
  enabled, frequency, new_opportunities_only, deadline_reminders,
  delivery_time, timezone
) on public.opportunity_alert_preferences to authenticated;

revoke all on public.opportunity_sources from anon, authenticated;
revoke all on public.opportunity_source_listings from anon, authenticated;
revoke all on public.opportunity_source_runs from anon, authenticated;
revoke all on public.opportunity_email_deliveries from anon, authenticated;
revoke all on public.opportunity_audit_log from anon, authenticated;
revoke all on public.opportunity_email_budget_reservations from anon, authenticated;

grant all on public.opportunities to service_role;
grant all on public.opportunity_user_records to service_role;
grant all on public.opportunity_saved_searches to service_role;
grant all on public.opportunity_alert_preferences to service_role;
grant all on public.opportunity_sources to service_role;
grant all on public.opportunity_source_listings to service_role;
grant all on public.opportunity_source_runs to service_role;
grant all on public.opportunity_email_deliveries to service_role;
grant all on public.opportunity_audit_log to service_role;
grant all on public.opportunity_email_budget_reservations to service_role;

create or replace function public.touch_opportunity_alert_preference()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_local_now timestamp without time zone;
  v_delivery_local timestamp without time zone;
begin
  new.updated_at := now();
  if not exists (select 1 from pg_timezone_names z where z.name = new.timezone) then
    raise exception 'Choose a valid time zone.' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' then
    if new.enabled and new.frequency <> 'off' and new.frequency <> 'hourly' then
      v_local_now := now() at time zone new.timezone;
      v_delivery_local := date_trunc('day', v_local_now) + (new.delivery_time - time '00:00');
      if v_delivery_local <= v_local_now then
        v_delivery_local := v_delivery_local + interval '1 day';
      end if;
      new.next_delivery_at := v_delivery_local at time zone new.timezone;
    else
      new.next_delivery_at := now();
    end if;
  elsif new.enabled is distinct from old.enabled
    or new.frequency is distinct from old.frequency
    or new.new_opportunities_only is distinct from old.new_opportunities_only
    or new.deadline_reminders is distinct from old.deadline_reminders
    or new.delivery_time is distinct from old.delivery_time
    or new.timezone is distinct from old.timezone then
    if new.enabled and new.frequency <> 'off' and new.frequency <> 'hourly' then
      v_local_now := now() at time zone new.timezone;
      v_delivery_local := date_trunc('day', v_local_now) + (new.delivery_time - time '00:00');
      if v_delivery_local <= v_local_now then
        v_delivery_local := v_delivery_local + interval '1 day';
      end if;
      new.next_delivery_at := v_delivery_local at time zone new.timezone;
    else
      new.next_delivery_at := now();
    end if;
  end if;
  return new;
end;
$$;

create trigger opportunity_alert_preference_touch
  before insert or update on public.opportunity_alert_preferences
  for each row execute function public.touch_opportunity_alert_preference();

create or replace function public.claim_opportunity_email_delivery(p_delivery_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  update public.opportunity_email_deliveries d set
    status = 'sending',
    attempt_count = attempt_count + 1,
    next_attempt_at = now() + interval '15 minutes'
  where d.id = p_delivery_id
    and d.attempt_count < 5
    and d.next_attempt_at <= now()
    and d.status in ('pending', 'failed', 'sending')
  returning d.id into v_id;
  return v_id;
end;
$$;

create or replace function public.claim_opportunity_source_refresh(
  p_source_id uuid,
  p_force boolean default false
)
returns setof public.opportunity_sources
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  return query
  update public.opportunity_sources s set
    last_attempt_at = now(),
    next_refresh_at = now() + interval '30 minutes',
    updated_at = now()
  where s.id = p_source_id
    and (p_force or s.enabled)
    and (p_force or s.next_refresh_at is null or s.next_refresh_at <= now())
    and (s.last_attempt_at is null or s.last_attempt_at <= now() - interval '5 minutes')
  returning s.*;
end;
$$;

create or replace function public.complete_opportunity_email_delivery(
  p_delivery_id uuid,
  p_sent boolean
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  update public.opportunity_email_deliveries d set
    status = case when p_sent then 'sent' else 'failed' end,
    sent_at = case when p_sent then now() else null end,
    next_attempt_at = case when p_sent then now()
      else now() + make_interval(mins => least(180, 5 * power(2, greatest(d.attempt_count - 1, 0))::integer))
      end
  where d.id = p_delivery_id and d.status = 'sending';
end;
$$;

create or replace function public.reserve_opportunity_email_budget(
  p_user_id uuid,
  p_batch_key text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_existing uuid;
  v_count integer;
  v_global_count integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_user_id is null or p_batch_key is null or length(p_batch_key) > 100 then
    raise exception 'Invalid email budget claim' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('opportunity_email_global_budget', 0));
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  select id into v_existing
  from public.opportunity_email_budget_reservations
  where user_id = p_user_id and batch_key = p_batch_key;
  if v_existing is not null then
    return true;
  end if;
  delete from public.opportunity_email_budget_reservations
  where created_at < now() - interval '24 hours';
  select count(*) into v_count
  from public.opportunity_email_budget_reservations
  where user_id = p_user_id and created_at >= now() - interval '24 hours';
  if v_count >= 24 then
    return false;
  end if;
  select count(*) into v_global_count
  from public.opportunity_email_budget_reservations
  where created_at >= now() - interval '24 hours';
  if v_global_count >= 500 then
    return false;
  end if;
  insert into public.opportunity_email_budget_reservations (user_id, batch_key)
  values (p_user_id, p_batch_key);
  return true;
end;
$$;

revoke all on function public.touch_opportunity_alert_preference() from public, anon, authenticated;
revoke all on function public.claim_opportunity_email_delivery(uuid) from public, anon, authenticated;
revoke all on function public.claim_opportunity_source_refresh(uuid, boolean) from public, anon, authenticated;
revoke all on function public.complete_opportunity_email_delivery(uuid, boolean) from public, anon, authenticated;
revoke all on function public.reserve_opportunity_email_budget(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_opportunity_email_delivery(uuid) to service_role;
grant execute on function public.claim_opportunity_source_refresh(uuid, boolean) to service_role;
grant execute on function public.complete_opportunity_email_delivery(uuid, boolean) to service_role;
grant execute on function public.reserve_opportunity_email_budget(uuid, text) to service_role;

create or replace function public.search_opportunities(
  p_search text default '',
  p_filters jsonb default '{}'::jsonb,
  p_limit integer default 24,
  p_offset integer default 0,
  p_user_id uuid default null
)
returns table (
  id uuid,
  employer_name text,
  title text,
  industry text,
  opportunity_type text,
  location text,
  country_code text,
  work_arrangement text,
  application_deadline date,
  compensation_text text,
  salary_min_gbp numeric,
  salary_max_gbp numeric,
  paid boolean,
  duration text,
  eligible_study_years text[],
  degree_subjects text[],
  degree_requirements text,
  description text,
  official_url text,
  source_name text,
  source_url text,
  first_seen_at timestamptz,
  last_verified_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_search text := btrim(coalesce(p_search, ''));
  v_types text[];
  v_industries text[];
  v_locations text[];
  v_arrangements text[];
  v_application_status text;
  v_paid text;
  v_year text;
  v_subject text;
  v_employer text;
  v_duration text;
  v_career_interest text;
  v_user_id uuid := coalesce(auth.uid(), p_user_id);
  v_min_salary numeric;
  v_deadline_days integer;
  v_sort text;
begin
  if p_user_id is not null
    and coalesce(auth.role(), '') <> 'service_role'
    and p_user_id is distinct from auth.uid() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if coalesce(jsonb_typeof(p_filters), 'null') <> 'object' or pg_column_size(p_filters) > 4096 then
    raise exception 'Invalid filters' using errcode = '22023';
  end if;
  if exists (
    select 1
    from unnest(array['types', 'industries', 'locations', 'arrangements']) key
    where p_filters ? key and jsonb_typeof(p_filters->key) <> 'array'
  ) then
    raise exception 'Invalid filter value' using errcode = '22023';
  end if;
  if length(v_search) > 120 or p_limit < 1 or p_limit > 50 or p_offset < 0 or p_offset > 10000 then
    raise exception 'Invalid search bounds' using errcode = '22023';
  end if;

  select array_agg(value) into v_types
  from jsonb_array_elements_text(coalesce(p_filters->'types', '[]'::jsonb));
  select array_agg(value) into v_industries
  from jsonb_array_elements_text(coalesce(p_filters->'industries', '[]'::jsonb));
  select array_agg(value) into v_locations
  from jsonb_array_elements_text(coalesce(p_filters->'locations', '[]'::jsonb));
  select array_agg(value) into v_arrangements
  from jsonb_array_elements_text(coalesce(p_filters->'arrangements', '[]'::jsonb));

  if coalesce(cardinality(v_types), 0) > 20
    or coalesce(cardinality(v_industries), 0) > 20
    or coalesce(cardinality(v_locations), 0) > 20
    or coalesce(cardinality(v_arrangements), 0) > 4 then
    raise exception 'Too many filter values' using errcode = '22023';
  end if;
  if exists (
    select 1
    from unnest(coalesce(v_types, '{}'::text[])) value
    where value not in (
      'spring_week', 'summer_internship', 'industrial_placement',
      'year_in_industry', 'graduate_scheme', 'degree_apprenticeship',
      'apprenticeship',
      'insight_programme', 'work_shadowing', 'part_time',
      'research_placement', 'virtual_work_experience', 'volunteering',
      'career_event', 'internship', 'other', 'unknown'
    )
  ) then
    raise exception 'Invalid opportunity type' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(coalesce(v_arrangements, '{}'::text[])) value
    where value not in ('remote', 'hybrid', 'on_site', 'unknown')
  ) then
    raise exception 'Invalid work arrangement' using errcode = '22023';
  end if;

  v_application_status := p_filters->>'application_status';
  if v_application_status is not null and v_application_status not in (
    'saved', 'planning', 'started', 'applied', 'assessment', 'interview',
    'offer', 'unsuccessful', 'withdrawn'
  ) then
    raise exception 'Invalid application status' using errcode = '22023';
  end if;
  v_paid := p_filters->>'paid';
  if v_paid is not null and v_paid not in ('paid', 'unpaid') then
    raise exception 'Invalid paid filter' using errcode = '22023';
  end if;
  v_year := p_filters->>'study_year';
  v_subject := nullif(left(btrim(p_filters->>'degree_subject'), 120), '');
  v_employer := nullif(left(btrim(p_filters->>'employer'), 120), '');
  v_duration := nullif(left(btrim(p_filters->>'duration'), 80), '');
  v_career_interest := nullif(left(btrim(p_filters->>'career_interest'), 100), '');
  v_sort := coalesce(p_filters->>'sort', 'uk_first');
  if v_sort not in ('newest', 'deadline', 'salary', 'uk_first', 'for_you') then
    raise exception 'Invalid sort order' using errcode = '22023';
  end if;
  if p_filters ? 'minimum_salary' then
    if p_filters->>'minimum_salary' !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' then
      raise exception 'Invalid minimum salary' using errcode = '22023';
    end if;
    v_min_salary := (p_filters->>'minimum_salary')::numeric;
  end if;
  if p_filters ? 'deadline_days' then
    if p_filters->>'deadline_days' !~ '^[0-9]{1,3}$' then
      raise exception 'Invalid deadline range' using errcode = '22023';
    end if;
    v_deadline_days := (p_filters->>'deadline_days')::integer;
    if v_deadline_days < 1 or v_deadline_days > 365 then
      raise exception 'Invalid deadline range' using errcode = '22023';
    end if;
  end if;

  return query
  with matches as (
    select o.*
    from public.opportunities o
    where o.status = 'open'
      and o.review_status = 'approved'
      and (
        v_search = ''
        or concat_ws(' ', o.title, o.employer_name, o.industry, o.location, o.description)
          ilike '%' || replace(replace(replace(v_search, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%' escape E'\\'
      )
      and (coalesce(cardinality(v_types), 0) = 0 or o.opportunity_type = any(v_types))
      and (coalesce(cardinality(v_industries), 0) = 0 or o.industry = any(v_industries))
      and (
        coalesce(cardinality(v_locations), 0) = 0
        or exists (select 1 from unnest(v_locations) loc where o.location ilike '%' || loc || '%')
      )
      and (coalesce(cardinality(v_arrangements), 0) = 0 or o.work_arrangement = any(v_arrangements))
      and (v_paid is null or (v_paid = 'paid' and o.paid is true) or (v_paid = 'unpaid' and o.paid is false))
      and (v_min_salary is null or o.salary_min_gbp >= v_min_salary)
      and (v_deadline_days is null or o.application_deadline between current_date and current_date + v_deadline_days)
      and (v_year is null or v_year = any(o.eligible_study_years))
      and (v_subject is null or v_subject = any(o.degree_subjects))
      and (v_employer is null or o.employer_name ilike '%' || v_employer || '%')
      and (v_duration is null or concat_ws(' ', o.duration, o.description) ilike '%' || v_duration || '%')
      and (v_career_interest is null or concat_ws(' ', o.title, o.industry, o.description) ilike '%' || v_career_interest || '%')
      and (v_application_status is null or exists (
        select 1 from public.opportunity_user_records r
        where r.user_id = v_user_id
          and r.opportunity_id = o.id
          and r.application_status = v_application_status
      ))
      and not exists (
        select 1 from public.opportunity_user_records hidden
        where hidden.user_id = v_user_id
          and hidden.opportunity_id = o.id
          and hidden.dismissed
      )
  ),
  scored as (
    select
      m.*,
      (
        case when exists (
          select 1
          from unnest(coalesce(sp.career_interests, '{}'::text[])) as interests(value)
          where btrim(interests.value) <> ''
            and position(lower(btrim(interests.value)) in lower(concat_ws(' ', m.title, m.industry, m.description))) > 0
        ) or exists (
          select 1
          from public.student_sector_preferences pref
          where pref.user_id = v_user_id
            and pref.preference <> 'excluded'
            and position(lower(btrim(pref.sector_name)) in lower(concat_ws(' ', m.title, m.industry, m.description))) > 0
        ) then 3 else 0 end
        + case when exists (
          select 1
          from unnest(coalesce(sp.skills, '{}'::text[])) as skills(value)
          where btrim(skills.value) <> ''
            and position(lower(btrim(skills.value)) in lower(concat_ws(' ', m.title, m.industry, m.description))) > 0
        ) then 1 else 0 end
        + case when exists (
          select 1
          from unnest(coalesce(sp.preferred_locations, '{}'::text[])) as locations(value)
          where btrim(locations.value) <> ''
            and position(lower(btrim(locations.value)) in lower(coalesce(m.location, ''))) > 0
        ) then 2 else 0 end
        + case when coalesce(sp.year_of_study, '') <> ''
          and sp.year_of_study = any(m.eligible_study_years) then 2 else 0 end
        + case when (
          case when m.work_arrangement = 'on_site' then 'onsite' else m.work_arrangement end
        ) = any(coalesce(sp.work_arrangements, '{}'::text[])) then 1 else 0 end
        + case when coalesce(sp.degree_subject, '') <> ''
          and exists (
            select 1
            from unnest(coalesce(m.degree_subjects, '{}'::text[])) as subjects(value)
            where lower(subjects.value) = lower(sp.degree_subject)
          ) then 2 else 0 end
      ) as recommendation_score
    from matches m
    left join public.student_profiles sp on sp.user_id = v_user_id
  )
  select
    s.id, s.employer_name, s.title, s.industry, s.opportunity_type, s.location,
    s.country_code, s.work_arrangement, s.application_deadline, s.compensation_text,
    s.salary_min_gbp, s.salary_max_gbp, s.paid, s.duration, s.eligible_study_years,
    s.degree_subjects, s.degree_requirements, s.description, s.official_url,
    s.source_name, s.source_url, s.first_seen_at, s.last_verified_at,
    count(*) over ()
  from scored s
  order by
    case when v_sort = 'for_you' then s.recommendation_score end desc nulls last,
    case when v_sort = 'uk_first' and s.country_code = 'GB' then 0 else 1 end,
    case when v_sort = 'deadline' then s.application_deadline end asc nulls last,
    case when v_sort = 'salary' then s.salary_min_gbp end desc nulls last,
    s.first_seen_at desc
  limit p_limit offset p_offset;
end;
$$;

revoke all on function public.search_opportunities(text, jsonb, integer, integer, uuid) from public;
grant execute on function public.search_opportunities(text, jsonb, integer, integer, uuid) to anon, authenticated, service_role;

create or replace function public.apply_opportunity_source_batch(p_source_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_item jsonb;
  v_source public.opportunity_sources%rowtype;
  v_opportunity_id uuid;
  v_url text;
  v_external_id text;
  v_deadline date;
  v_status text;
  v_inserted integer := 0;
  v_updated integer := 0;
  v_closed integer := 0;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if coalesce(jsonb_typeof(p_items), 'null') <> 'array' then
    raise exception 'Invalid opportunity batch' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 500 or pg_column_size(p_items) > 2000000 then
    raise exception 'Invalid opportunity batch' using errcode = '22023';
  end if;

  select * into v_source
  from public.opportunity_sources
  where id = p_source_id;
  if not found then
    raise exception 'Unknown source' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_external_id := nullif(btrim(v_item->>'external_id'), '');
    v_url := nullif(btrim(v_item->>'official_url'), '');
    if v_external_id is null or length(v_external_id) > 200 or v_url is null
      or v_url !~ '^https://(boards\.greenhouse\.io|job-boards\.greenhouse\.io|jobs\.lever\.co|jobs\.eu\.lever\.co|jobs\.ashbyhq\.com)/[^[:space:]<>"]+$' then
      raise exception 'Invalid source listing' using errcode = '22023';
    end if;

    v_deadline := null;
    if coalesce(v_item->>'application_deadline', '') <> '' then
      if v_item->>'application_deadline' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        raise exception 'Invalid application deadline' using errcode = '22023';
      end if;
      v_deadline := (v_item->>'application_deadline')::date;
    end if;
    v_status := case when v_deadline is not null and v_deadline < current_date then 'expired' else 'open' end;

    select id into v_opportunity_id
    from public.opportunities o
    where o.canonical_url = v_url;

    if v_opportunity_id is null then
      insert into public.opportunities (
        employer_name, title, industry, opportunity_type, location, country_code,
        work_arrangement, application_deadline, compensation_text, salary_min_gbp,
        salary_max_gbp, paid, duration, eligible_study_years, degree_subjects,
        degree_requirements, description, official_url, canonical_url, source_name,
        source_url, source_id, source_external_id, source_published_at, status, closed_at
      ) values (
        v_source.employer_name,
        left(coalesce(nullif(btrim(v_item->>'title'), ''), 'Untitled opportunity'), 240),
        v_source.industry,
        coalesce(nullif(v_item->>'opportunity_type', ''), 'unknown'),
        nullif(left(btrim(v_item->>'location'), 240), ''),
        case when upper(v_item->>'country_code') ~ '^[A-Z]{2}$' then upper(v_item->>'country_code') end,
        case when v_item->>'work_arrangement' in ('remote', 'hybrid', 'on_site') then v_item->>'work_arrangement' else 'unknown' end,
        v_deadline,
        nullif(left(btrim(v_item->>'compensation_text'), 240), ''),
        case when v_item->>'salary_min_gbp' ~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then (v_item->>'salary_min_gbp')::numeric end,
        case when v_item->>'salary_max_gbp' ~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then (v_item->>'salary_max_gbp')::numeric end,
        case when v_item->>'paid' = 'true' then true when v_item->>'paid' = 'false' then false end,
        nullif(left(btrim(v_item->>'duration'), 160), ''),
        case when jsonb_typeof(v_item->'eligible_study_years') = 'array'
          then array(select left(value, 60) from jsonb_array_elements_text(v_item->'eligible_study_years') limit 20)
          else '{}'::text[] end,
        case when jsonb_typeof(v_item->'degree_subjects') = 'array'
          then array(select left(value, 120) from jsonb_array_elements_text(v_item->'degree_subjects') limit 20)
          else '{}'::text[] end,
        nullif(left(btrim(v_item->>'degree_requirements'), 1000), ''),
        nullif(left(btrim(v_item->>'description'), 5000), ''),
        v_url, v_url, v_source.employer_name, v_source.board_url, p_source_id,
        v_external_id, nullif(v_item->>'published_at', '')::timestamptz,
        v_status, case when v_status = 'open' then null else now() end
      ) returning id into v_opportunity_id;
      v_inserted := v_inserted + 1;
    else
      update public.opportunities o set
        employer_name = v_source.employer_name,
        title = left(coalesce(nullif(btrim(v_item->>'title'), ''), o.title), 240),
        industry = coalesce(v_source.industry, o.industry),
        opportunity_type = case when v_item->>'opportunity_type' in (
          'spring_week', 'summer_internship', 'industrial_placement',
          'year_in_industry', 'graduate_scheme', 'degree_apprenticeship',
          'insight_programme', 'work_shadowing', 'part_time',
          'research_placement', 'virtual_work_experience', 'volunteering',
          'career_event', 'internship', 'other', 'unknown'
        ) then v_item->>'opportunity_type' else o.opportunity_type end,
        location = coalesce(nullif(left(btrim(v_item->>'location'), 240), ''), o.location),
        country_code = case when upper(v_item->>'country_code') ~ '^[A-Z]{2}$'
          then upper(v_item->>'country_code') else o.country_code end,
        work_arrangement = case when v_item->>'work_arrangement' in ('remote', 'hybrid', 'on_site')
          then v_item->>'work_arrangement' else o.work_arrangement end,
        application_deadline = coalesce(v_deadline, o.application_deadline),
        compensation_text = coalesce(nullif(left(btrim(v_item->>'compensation_text'), 240), ''), o.compensation_text),
        salary_min_gbp = case when v_item->>'salary_min_gbp' ~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
          then (v_item->>'salary_min_gbp')::numeric else o.salary_min_gbp end,
        salary_max_gbp = case when v_item->>'salary_max_gbp' ~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
          then (v_item->>'salary_max_gbp')::numeric else o.salary_max_gbp end,
        paid = case when v_item->>'paid' = 'true' then true when v_item->>'paid' = 'false' then false else o.paid end,
        duration = coalesce(nullif(left(btrim(v_item->>'duration'), 160), ''), o.duration),
        description = coalesce(nullif(left(btrim(v_item->>'description'), 5000), ''), o.description),
        source_name = v_source.employer_name,
        source_url = v_source.board_url,
        source_id = p_source_id,
        source_external_id = v_external_id,
        source_published_at = coalesce(nullif(v_item->>'published_at', '')::timestamptz, o.source_published_at),
        status = case when o.review_status = 'removed' then o.status else v_status end,
        closed_at = case when o.review_status = 'removed' then o.closed_at
          when v_status = 'open' then null else coalesce(o.closed_at, now()) end,
        last_verified_at = now(),
        updated_at = now()
      where o.id = v_opportunity_id;
      v_updated := v_updated + 1;
    end if;

    insert into public.opportunity_source_listings (
      source_id, external_id, opportunity_id, source_url, listing_status, verified_at
    ) values (
      p_source_id, v_external_id, v_opportunity_id, v_url, v_status, now()
    )
    on conflict (source_id, external_id) do update set
      opportunity_id = excluded.opportunity_id,
      source_url = excluded.source_url,
      listing_status = excluded.listing_status,
      verified_at = excluded.verified_at;
  end loop;

  update public.opportunity_source_listings l set
    listing_status = 'closed',
    verified_at = now()
  where l.source_id = p_source_id
    and l.listing_status = 'open'
    and not exists (
      select 1 from jsonb_array_elements(p_items) item
      where item->>'external_id' = l.external_id
    );
  get diagnostics v_closed = row_count;

  update public.opportunities o set
    status = 'closed',
    closed_at = coalesce(o.closed_at, now()),
    updated_at = now()
  where o.status = 'open'
    and o.review_status = 'approved'
    and exists (
      select 1 from public.opportunity_source_listings l
      where l.source_id = p_source_id and l.opportunity_id = o.id
    )
    and not exists (
      select 1 from public.opportunity_source_listings l
      where l.opportunity_id = o.id and l.listing_status = 'open'
    );

  return jsonb_build_object(
    'inserted', v_inserted,
    'updated', v_updated,
    'closed', v_closed
  );
end;
$$;

revoke all on function public.apply_opportunity_source_batch(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_opportunity_source_batch(uuid, jsonb) to service_role;
