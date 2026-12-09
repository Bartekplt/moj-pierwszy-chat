begin;

create table if not exists public.user_profiles (
  name text,
  preferences jsonb not null default '{}'::jsonb
    check (jsonb_typeof(preferences) = 'object')
);

-- Każdy wiersz ma ten sam klucz w indeksie. PostgreSQL dopuści tylko jeden profil.
create unique index if not exists user_profiles_single_owner_idx
  on public.user_profiles ((true));

alter table public.user_profiles enable row level security;
revoke all on table public.user_profiles from public, anon, authenticated;
grant select, insert on table public.user_profiles to service_role;
grant update (name, preferences) on public.user_profiles to service_role;

-- Zachowaj domyślne numerowanie, jeśli istniejąca tabela ma kolumnę typu serial.
do $$
declare
  owned_sequence text;
begin
  for owned_sequence in
    select pg_get_serial_sequence('public.user_profiles', attname)
    from pg_attribute
    where attrelid = 'public.user_profiles'::regclass and attnum > 0 and not attisdropped
  loop
    if owned_sequence is not null then
      execute format('grant usage on sequence %s to service_role', owned_sequence::regclass);
    end if;
  end loop;
end;
$$;

create or replace function public.save_user_profile(p_name text, p_preferences jsonb)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_name text := nullif(btrim(p_name), '');
  new_preferences jsonb := coalesce(p_preferences, '{}'::jsonb);
begin
  if jsonb_typeof(new_preferences) <> 'object' then
    raise exception 'Profile preferences must be a JSON object' using errcode = '22023';
  end if;

  if new_name is null and new_preferences = '{}'::jsonb then
    return false;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.user_profiles:single_owner', 0)
  );

  update public.user_profiles
  set name = coalesce(new_name, name),
      preferences = coalesce(preferences, '{}'::jsonb) || new_preferences
  where coalesce(jsonb_typeof(preferences), 'object') = 'object';

  if found then
    return true;
  end if;

  if exists (select 1 from public.user_profiles) then
    raise exception 'Stored profile preferences must be a JSON object' using errcode = '22023';
  end if;

  insert into public.user_profiles (name, preferences)
  values (new_name, new_preferences);
  return true;
end;
$$;

revoke all on function public.save_user_profile(text, jsonb) from public, anon, authenticated;
grant execute on function public.save_user_profile(text, jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
