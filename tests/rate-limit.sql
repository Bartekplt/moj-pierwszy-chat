-- Uruchom przez psql -X -f tests/rate-limit.sql w pustej, lokalnej bazie testowej.
\set ON_ERROR_STOP on
begin;

create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql as 'select null::uuid';

\ir ../baza.sql

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002');

set local role service_role;

do $$
declare
  account_a constant uuid := '00000000-0000-0000-0000-000000000001';
  account_b constant uuid := '00000000-0000-0000-0000-000000000002';
  retry_after integer;
begin
  for attempt in 1..50 loop
    if public.reserve_api_usage(account_a, null, 'chat', null, 50) is distinct from 0 then
      raise exception 'Wywołanie % konta A powinno przejść', attempt;
    end if;
  end loop;

  retry_after := public.reserve_api_usage(account_a, null, 'chat', null, 50);
  if retry_after is null or retry_after not between 1 and 3600 or
     (select count(*) from public.api_usage where user_id = account_a) <> 50 then
    raise exception '51. próba powinna zwrócić czas oczekiwania i nie tworzyć wpisu';
  end if;
  raise notice 'Konto A: 50 przyjętych, 51. odrzucone, czas oczekiwania: % s.', retry_after;

  if public.reserve_api_usage(account_b, null, 'chat', null, 50) is distinct from 0 then
    raise exception 'Limit konta A nie powinien blokować konta B';
  end if;
  raise notice 'Konto B: pierwsze wywołanie przyjęte mimo wyczerpania limitu A.';

  update public.api_usage
    set created_at = clock_timestamp() - interval '60 minutes'
    where user_id = account_a;
  if public.reserve_api_usage(account_a, null, 'chat', null, 50) is distinct from 0 then
    raise exception 'Po godzinie konto A powinno móc wysłać nową wiadomość';
  end if;
  raise notice 'Konto A po symulowanej godzinie: nowe wywołanie przyjęte.';
end;
$$;

do $$
declare
  account_a constant uuid := '00000000-0000-0000-0000-000000000001';
  account_b constant uuid := '00000000-0000-0000-0000-000000000002';
  start_at timestamptz;
  next_midnight timestamptz;
  reserved jsonb;
  dashboard jsonb;
begin
  start_at := date_trunc('day', clock_timestamp() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw';
  next_midnight := (date_trunc('day', clock_timestamp() at time zone 'Europe/Warsaw') + interval '1 day') at time zone 'Europe/Warsaw';

  insert into public.api_usage (created_at, user_id, endpoint, input_tokens)
    values (start_at - interval '1 microsecond', account_a, 'chat', 10000);
  reserved := public.reserve_metered_api_usage(account_a, 'a@example.test', 'chat', 'requested', 50, 10000);
  if reserved->>'id' is null then raise exception 'Wczorajsze 10 000 tokenów nie blokuje dzisiejszego wywołania'; end if;
  update public.api_usage set model = 'actual', input_tokens = 8500, output_tokens = 1500
    where id = (reserved->>'id')::bigint;
  for attempt in 1..3 loop
    reserved := public.reserve_metered_api_usage(account_a, 'a@example.test', 'chat', 'requested', 50, 10000);
    if reserved->>'kind' is distinct from 'limit dzienny' or
      (reserved->>'resetAt')::timestamptz is distinct from next_midnight then
      raise exception 'Dzienny limit powinien odnowić się o północy w Warszawie';
    end if;
  end loop;

  raise notice 'Wczorajsze 10 000 tokenów nie blokuje dzisiejszego wywołania. Dzisiejsze 10 000 blokuje następną próbę.';

  reserved := public.reserve_metered_api_usage(account_b, 'b@example.test', 'chat', 'requested', 1, 10000);
  if reserved->>'kind' is distinct from 'limit godzinowy' then raise exception 'Niezależny limit godzinowy'; end if;
  if (select count(*) from public.security_events) <> 2 then raise exception 'Alerty powinny być jednorazowe'; end if;

  dashboard := public.security_overview(10000);
  if (dashboard#>>'{leaders,0,tokens}')::int is distinct from 10000 or
    jsonb_array_length(dashboard->'alerts') <> 2 or jsonb_array_length(dashboard->'logs') <> 2 then
    raise exception 'Nieprawidłowe dane panelu';
  end if;
  raise notice 'Limit dzienny i godzinowy działają osobno. Panel pokazuje 10 000 tokenów i dwa alerty bez duplikatów.';

  if (dashboard#>>'{period,startsAt}')::timestamptz is distinct from start_at or
    (dashboard#>>'{period,endsAt}')::timestamptz is distinct from next_midnight or
    (dashboard#>>'{period,remainingSeconds}')::int is distinct from
      ceil(extract(epoch from (next_midnight - now())))::int then
    raise exception 'Panel powinien pokazać oba krańce dnia i czas do polskiej północy';
  end if;

  update public.api_usage set input_tokens = 7999 where user_id = account_b;
  dashboard := public.security_overview(10000);
  if jsonb_array_length(dashboard->'warnings') <> 0 then raise exception 'Alert poniżej 80%%'; end if;
  update public.api_usage set input_tokens = 8000 where user_id = account_b;
  dashboard := public.security_overview(10000);
  if (dashboard#>>'{warnings,0,tokens}')::int is distinct from 8000 or
    jsonb_array_length(dashboard->'warnings') <> 1 then raise exception 'Brak alertu przy 80%%'; end if;

  update public.api_usage set input_tokens = 10000 where user_id = account_b;
  dashboard := public.security_overview(10000);
  if jsonb_array_length(dashboard->'alerts') <> 3 or jsonb_array_length(dashboard->'warnings') <> 0 then
    raise exception 'Przy 100%% alarm powinien zastąpić ostrzeżenie';
  end if;
  raise notice 'Panel ostrzega przy 8 000 tokenów, a przy 10 000 pokazuje osiągnięcie limitu.';

  update public.security_events set created_at = clock_timestamp() - interval '11 minutes' where user_id = account_a;
  perform public.reserve_metered_api_usage(account_a, 'a@example.test', 'chat', 'requested', 50, 10000);
  if (select count(*) from public.security_events where user_id = account_a) <> 2 then
    raise exception 'Po 10 minutach powinno powstać kolejne zdarzenie';
  end if;

  update public.api_usage set created_at = start_at - interval '1 microsecond' where user_id = account_a;
  reserved := public.reserve_metered_api_usage(account_a, 'a@example.test', 'chat', 'requested', 50, 10000);
  if reserved->>'id' is null then raise exception 'Tokeny sprzed północy powinny wypaść z licznika'; end if;
  raise notice 'Limit zdarzeń odnawia się po 10 minutach, a zużycie sprzed polskiej północy wypada z licznika.';
end;
$$;

reset role;
-- Celowo dajemy SELECT w bazie testowej, by sprawdzić również działanie RLS.
grant select on public.api_usage, public.security_events to anon, authenticated;
do $$
declare
  tested_role text;
begin
  foreach tested_role in array array['anon', 'authenticated'] loop
    execute format('set local role %I', tested_role);
    if has_function_privilege(current_user, 'public.security_overview(integer)', 'execute') then
      raise exception 'Rola % może wywołać funkcję panelu', tested_role;
    end if;
    if exists (select 1 from public.api_usage) or exists (select 1 from public.security_events) then
      raise exception 'Rola % widzi rejestr użycia lub zdarzenia bezpieczeństwa', tested_role;
    end if;
    execute 'reset role';
  end loop;
  raise notice 'anon i authenticated nie mogą wywołać funkcji panelu ani odczytać danych z tabel.';
end;
$$;

rollback;
