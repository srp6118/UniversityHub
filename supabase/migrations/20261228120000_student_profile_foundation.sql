create table public.student_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  current_location text not null default '' check (char_length(current_location) <= 160),
  preferred_locations text[] not null default '{}'
    check (cardinality(preferred_locations) <= 30),
  willing_to_relocate boolean,
  work_arrangements text[] not null default '{}'
    check (work_arrangements <@ array['onsite', 'hybrid', 'remote']::text[]),
  right_to_work_note text not null default '' check (char_length(right_to_work_note) <= 500),
  institution text not null default '' check (char_length(institution) <= 200),
  degree_subject text not null default '' check (char_length(degree_subject) <= 200),
  degree_type text not null default '' check (char_length(degree_type) <= 100),
  year_of_study text not null default '' check (char_length(year_of_study) <= 80),
  expected_graduation date,
  grades text not null default '' check (char_length(grades) <= 300),
  modules text[] not null default '{}' check (cardinality(modules) <= 50),
  achievements text not null default '' check (char_length(achievements) <= 3000),
  certifications text[] not null default '{}' check (cardinality(certifications) <= 50),
  experience_summary text not null default '' check (char_length(experience_summary) <= 5000),
  skills text[] not null default '{}' check (cardinality(skills) <= 100),
  languages text[] not null default '{}' check (cardinality(languages) <= 30),
  career_interests text[] not null default '{}' check (cardinality(career_interests) <= 50),
  preferred_employers text[] not null default '{}' check (cardinality(preferred_employers) <= 100),
  linkedin_url text not null default '' check (char_length(linkedin_url) <= 500),
  salary_min_gbp numeric(12, 2) check (salary_min_gbp is null or salary_min_gbp between 0 and 10000000),
  salary_max_gbp numeric(12, 2) check (salary_max_gbp is null or salary_max_gbp between 0 and 10000000),
  availability text not null default '' check (char_length(availability) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    salary_min_gbp is null
    or salary_max_gbp is null
    or salary_min_gbp <= salary_max_gbp
  )
);

create trigger student_profiles_set_updated_at
before update on public.student_profiles
for each row execute function public.set_updated_at();

alter table public.student_profiles enable row level security;

create policy "Users can read their own student profile"
  on public.student_profiles for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert their own student profile"
  on public.student_profiles for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own student profile"
  on public.student_profiles for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update on public.student_profiles to authenticated;

create table public.student_sector_preferences (
  user_id uuid not null references auth.users (id) on delete cascade,
  normalized_name text not null
    check (char_length(normalized_name) between 1 and 100)
    check (normalized_name = lower(btrim(normalized_name))),
  sector_name text not null check (char_length(btrim(sector_name)) between 1 and 100),
  preference text not null check (preference in ('preferred', 'explore', 'excluded')),
  preference_rank integer not null check (preference_rank between 1 and 50),
  updated_at timestamptz not null default now(),
  primary key (user_id, normalized_name)
);

create index student_sector_preferences_rank_idx
  on public.student_sector_preferences (user_id, preference, preference_rank);

alter table public.student_sector_preferences enable row level security;

create policy "Users can read their own sector preferences"
  on public.student_sector_preferences for select
  to authenticated
  using ((select auth.uid()) = user_id);

grant select on public.student_sector_preferences to authenticated;

create function public.save_student_sector_preferences(p_preferences jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_preference jsonb;
  v_name text;
  v_normalized_name text;
  v_preference_type text;
  v_rank integer;
  v_names text[] := '{}';
begin
  if v_user_id is null then
    raise exception 'Sign in to save sector preferences.';
  end if;
  if p_preferences is null or jsonb_typeof(p_preferences) is distinct from 'array' then
    raise exception 'Choose no more than 50 sector preferences.';
  end if;
  if jsonb_array_length(p_preferences) > 50 then
    raise exception 'Choose no more than 50 sector preferences.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_preferences) as item(value)
    where jsonb_typeof(item.value) is distinct from 'object'
      or jsonb_typeof(item.value -> 'name') is distinct from 'string'
      or coalesce(char_length(btrim(item.value ->> 'name')), 0) not between 1 and 100
      or jsonb_typeof(item.value -> 'preference') is distinct from 'string'
      or coalesce(item.value ->> 'preference', '') not in ('preferred', 'explore', 'excluded')
      or jsonb_typeof(item.value -> 'rank') is distinct from 'number'
      or coalesce(item.value ->> 'rank', '') !~ '^[1-9][0-9]?$'
      or case
        when coalesce(item.value ->> 'rank', '') ~ '^[1-9][0-9]?$'
          then (item.value ->> 'rank')::integer not between 1 and 50
        else true
      end
  ) then
    raise exception 'A sector preference is invalid.';
  end if;

  if (
    select count(*) <> count(distinct lower(btrim(item.value ->> 'name')))
    from jsonb_array_elements(p_preferences) as item(value)
  ) then
    raise exception 'Each sector can only be selected once.';
  end if;
  if (
    select count(*) <> count(distinct (item.value ->> 'rank')::integer)
    from jsonb_array_elements(p_preferences) as item(value)
  ) then
    raise exception 'Each sector must have a unique rank.';
  end if;

  for v_preference in select value from jsonb_array_elements(p_preferences)
  loop
    v_name := btrim(v_preference ->> 'name');
    v_normalized_name := lower(v_name);
    v_preference_type := v_preference ->> 'preference';
    v_rank := (v_preference ->> 'rank')::integer;
    v_names := array_append(v_names, v_normalized_name);

    insert into public.student_sector_preferences (
      user_id, normalized_name, sector_name, preference, preference_rank, updated_at
    )
    values (
      v_user_id, v_normalized_name, v_name, v_preference_type, v_rank, now()
    )
    on conflict (user_id, normalized_name) do update
    set sector_name = excluded.sector_name,
        preference = excluded.preference,
        preference_rank = excluded.preference_rank,
        updated_at = now();
  end loop;

  delete from public.student_sector_preferences
  where user_id = v_user_id
    and not (normalized_name = any(v_names));
end;
$$;

revoke all on function public.save_student_sector_preferences(jsonb)
  from public, anon, authenticated;
grant execute on function public.save_student_sector_preferences(jsonb)
  to authenticated;
