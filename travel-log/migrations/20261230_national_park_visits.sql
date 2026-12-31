-- Famstamp National Parks Log: additive Supabase schema migration (DO NOT run automatically).
-- Target project: ercowufdbmvqagshduxh
-- STRICTLY ADDITIVE: 1 new table, 2 indexes, RLS enabled with member policies.
-- No DROP, DELETE, TRUNCATE, or ALTER of any existing table or function. Safe to run more than once.
-- Until this migration is applied, the National Parks Log works fully on the local-storage fallback (fs-parks-log-v1).

create table if not exists public.national_park_visits (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  client_id   text not null check (char_length(client_id) between 4 and 80),
  park_id     text not null check (char_length(park_id) between 2 and 80),
  visited_on  date not null,
  method      text not null check (method in ('gps', 'manual')),
  lat         double precision,
  lon         double precision,
  dist_km     double precision,
  note        text not null default '' check (char_length(note) <= 500),
  photo_path  text check (photo_path is null or char_length(photo_path) <= 260),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  server_at   timestamptz not null default now(),
  deleted_at  timestamptz,
  unique (family_id, client_id)
);

create index if not exists idx_npv_family_server
  on public.national_park_visits (family_id, server_at);

create index if not exists idx_npv_family_park
  on public.national_park_visits (family_id, park_id)
  where deleted_at is null;

alter table public.national_park_visits enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'national_park_visits'
      and policyname = 'npv_member_select'
  ) then
    create policy npv_member_select
      on public.national_park_visits
      for select
      to authenticated
      using (public.is_member(family_id));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'national_park_visits'
      and policyname = 'npv_member_insert'
  ) then
    create policy npv_member_insert
      on public.national_park_visits
      for insert
      to authenticated
      with check (public.is_member(family_id));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'national_park_visits'
      and policyname = 'npv_member_update'
  ) then
    create policy npv_member_update
      on public.national_park_visits
      for update
      to authenticated
      using (public.is_member(family_id))
      with check (public.is_member(family_id));
  end if;
end
$$;
