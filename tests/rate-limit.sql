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

-- Oddzielne konta pozwalają sprawdzić rezerwacje bez wpływu poprzednich prób.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000003'),
  ('00000000-0000-0000-0000-000000000004');

set local role service_role;
do $$
declare
  account_c constant uuid := '00000000-0000-0000-0000-000000000003';
  account_d constant uuid := '00000000-0000-0000-0000-000000000004';
  today constant date := (clock_timestamp() at time zone 'Europe/Warsaw')::date;
  prior bigint;
  first_call bigint;
  second_call bigint;
  third_call bigint;
  image_call bigint;
  result jsonb;
  kind text;
  daily public.provider_daily_budget%rowtype;
begin
  insert into public.api_usage (created_at, user_id, endpoint, reserved_tokens)
    values ((today::timestamp at time zone 'Europe/Warsaw') - interval '1 microsecond', account_c, 'chat', 1000)
    returning id into prior;
  result := public.reserve_provider_budget(prior, account_c, 1, 1000, 'model', 8, 8);
  if result is distinct from '{"granted":false,"reason":"day_changed","retryAfter":1}'::jsonb then
    raise exception 'Wczorajszy wpis nie może dostać dzisiejszej rezerwacji';
  end if;

  first_call := (public.reserve_metered_api_usage(account_c, null, 'chat', 'test', 50, 1000)->>'id')::bigint;
  second_call := (public.reserve_metered_api_usage(account_c, null, 'chat', 'test', 50, 1000)->>'id')::bigint;
  third_call := (public.reserve_metered_api_usage(account_c, null, 'chat', 'test', 50, 1000)->>'id')::bigint;
  image_call := (public.reserve_metered_api_usage(account_d, null, 'image', 'test', 50, 1000)->>'id')::bigint;

  begin
    perform public.reserve_provider_budget(first_call, account_d, 1, 1000, 'model', 8, 8);
    raise exception 'Rezerwacja powinna sprawdzić właściciela wpisu';
  exception when no_data_found then null;
  end;

  for step in 1..2 loop
    result := public.reserve_provider_budget(first_call, account_c, 400, 1000, 'model', 8, 8);
    if result->>'granted' is distinct from 'true' then raise exception 'Odrzucono krok %', step; end if;
  end loop;
  if (select reserved_tokens from public.api_usage where id = first_call) is distinct from 800 then
    raise exception 'Kroki tego samego czatu powinny sumować się przed rozliczeniem';
  end if;
  -- Niepełny pomiar zachowuje rezerwację bez doliczania tych samych tokenów drugi raz.
  update public.api_usage set input_tokens = 200 where id = first_call;
  result := public.reserve_provider_budget(second_call, account_c, 201, 1000, 'model', 8, 8);
  if result->>'reason' is distinct from 'account' or result->>'granted' is distinct from 'false'
     or coalesce((result->>'retryAfter')::integer, 0) not between 1 and 90000 then
    raise exception 'Rezerwacja powyżej dostępnej puli powinna zwrócić odmowę i czas oczekiwania';
  end if;
  result := public.reserve_provider_budget(second_call, account_c, 200, 1000, 'model', 8, 8);
  if result->>'granted' is distinct from 'true' then raise exception 'Limit powinien dopuścić ostatnie 200 tokenów'; end if;

  result := public.reserve_provider_budget(third_call, account_c, 1, 1000, 'model', 8, 8);
  if result->>'reason' is distinct from 'account' or
     (select count(*) from public.security_events where user_id = account_c and security_events.kind = 'limit dzienny') <> 1 then
    raise exception 'Częściowy pomiar zwolnił rezerwację albo powielił alert';
  end if;
  result := public.reserve_provider_budget(image_call, account_d, 200, 1000, 'image', 8, 1);
  if result->>'granted' is distinct from 'true' then raise exception 'Limit konta C zablokował obraz konta D'; end if;
  result := public.reserve_provider_budget(image_call, account_d, 200, 1000, 'image', 8, 1);
  if result->>'reason' is distinct from 'project' or
     (select reserved_tokens from public.api_usage where id = image_call) is distinct from 200 then
    raise exception 'Drugi obraz musi być odrzucony bez zajmowania tokenów';
  end if;

  -- Kompletny PATCH zwalnia niewykorzystaną część.
  update public.api_usage set input_tokens = 200, output_tokens = 100, reserved_tokens = 0 where id = first_call;
  result := public.reserve_provider_budget(third_call, account_c, 501, 1000, 'model', 8, 8);
  if result->>'reason' is distinct from 'account' then raise exception 'Nie uwzględniono pełnego pomiaru'; end if;
  result := public.reserve_provider_budget(third_call, account_c, 500, 1000, 'model', 8, 8);
  if result->>'granted' is distinct from 'true' then raise exception 'Rozliczenie nie zwolniło 500 tokenów'; end if;
  raise notice 'Osobne konta, polska północ, kroki czatu, rozliczenie oraz limit obrazów działają.';

  foreach kind in array array['webhook', 'briefing'] loop
    result := public.reserve_provider_budget(null, null, 1, null, kind, 8, 1);
    if result->>'granted' is distinct from 'true' then raise exception 'Pierwsze wywołanie % powinno przejść', kind; end if;
    result := public.reserve_provider_budget(null, null, 1, null, kind, 8, 1);
    if result->>'reason' is distinct from 'project' then raise exception 'Nie zadziałał limit dla %', kind; end if;
  end loop;
  result := public.reserve_provider_budget(null, null, 1, null, 'webhook', 8, 3);
  if result->>'granted' is distinct from 'true' then raise exception 'Ostatnie wywołanie projektu powinno przejść'; end if;
  result := public.reserve_provider_budget(null, null, 1, null, 'webhook', 8, 3);
  if result->>'reason' is distinct from 'project' then raise exception 'Przekroczono wspólny limit wywołań'; end if;
  result := public.reserve_provider_budget(image_call, account_d, 1, 1000, 'image', 8, 3);
  if result->>'reason' is distinct from 'project' then raise exception 'Obraz ominął limit projektu'; end if;
  select * into strict daily from public.provider_daily_budget where local_day = today;
  if (daily.calls, daily.images, daily.webhooks, daily.briefings) is distinct from (8, 1, 2, 1) then
    raise exception 'Nieprawidłowe liczniki po udanych i odrzuconych próbach';
  end if;
  raise notice 'Obrazy i automatyzacje korzystają z odrębnych limitów i wspólnej puli projektu.';
end;
$$;

reset role;
do $$
declare
  tested_role text;
  routine constant text := 'public.reserve_provider_budget(bigint,uuid,integer,integer,text,integer,integer)';
begin
  foreach tested_role in array array['anon', 'authenticated'] loop
    if has_function_privilege(tested_role, routine, 'EXECUTE') or
       has_table_privilege(tested_role, 'public.provider_daily_budget', 'SELECT, INSERT, UPDATE, DELETE') then
      raise exception 'Rola % otrzymała dostęp do budżetu dostawcy', tested_role;
    end if;
    -- Nawet po celowym nadaniu odczytu w tym teście RLS musi ukrywać liczniki.
    execute format('grant select on public.provider_daily_budget to %I', tested_role);
    execute format('set local role %I', tested_role);
    if exists (select 1 from public.provider_daily_budget) then
      raise exception 'Rola % widzi dzienne liczniki mimo RLS', tested_role;
    end if;
    execute 'reset role';
  end loop;
  raise notice 'Funkcja i dzienne liczniki dostawcy są niedostępne dla anon i authenticated.';
end;
$$;

-- Symulacja wpisu sprzed migracji oraz nowej notatki zapisanej w dwóch etapach.
set local role service_role;
do $$
declare
  started_at constant timestamptz := clock_timestamp();
  expires_at timestamptz;
  note_id bigint;
  legacy_id bigint;
  regular_id bigint;
begin
  insert into public.briefings (created_at, content, trigger_type, sources)
    values (now() - interval '90 days', 'Starsza notatka', 'webhook', '{"event_id":"legacy"}')
    returning id into legacy_id;
  update public.briefings set webhook_expires_at = null where id = legacy_id;
  insert into public.briefings (created_at, content, trigger_type, sources)
    values (now() - interval '90 days', 'Poranny raport', 'cron', '{"EUR":4}')
    returning id into regular_id;

  insert into public.briefings (event_id, content, status, trigger_type, sources)
    values ('retention-1', '', 'przetwarzanie', 'webhook', '{"type":"test"}')
    returning id into note_id;
  update public.briefings set content = 'Nowa notatka', status = 'ok'
    where id = note_id returning webhook_expires_at into expires_at;
  if expires_at is null or expires_at not between started_at + interval '30 days' and clock_timestamp() + interval '30 days' then
    raise exception 'Nowa notatka powinna otrzymać termin za 30 dni';
  end if;
  insert into public.briefings (content, trigger_type) values ('Raport ręczny', 'ręcznie');
  if not exists (select 1 from public.briefings where id = note_id and content = 'Nowa notatka'
      and sources = '{"type":"test"}'::jsonb and webhook_expires_at = expires_at) then
    raise exception 'Notatkę zmieniono przed terminem';
  end if;

  update public.briefings set webhook_expires_at = statement_timestamp() - interval '1 second' where id = note_id;
  insert into public.briefings (content, trigger_type) values ('Kolejny raport', 'cron');
  if not exists (select 1 from public.briefings where id = note_id and event_id = 'retention-1'
      and status = 'ok' and content = 'Treść notatki usunięto po 30 dniach.'
      and sources is null and webhook_expires_at is null) then
    raise exception 'Po upływie terminu należy usunąć treść i źródła, zachowując klucz zdarzenia i status';
  end if;
  begin
    insert into public.briefings (event_id, content, trigger_type) values ('retention-1', 'Kopia', 'webhook');
    raise exception 'Wygasłe zdarzenie nie może zostać przetworzone drugi raz';
  exception when unique_violation then null;
  end;
  if not exists (select 1 from public.briefings where id = legacy_id and content = 'Starsza notatka'
      and sources = '{"event_id":"legacy"}'::jsonb and webhook_expires_at is null)
    or not exists (select 1 from public.briefings where id = regular_id and content = 'Poranny raport'
      and sources = '{"EUR":4}'::jsonb and webhook_expires_at is null) then
    raise exception 'Zmieniono wcześniejsze zdarzenie bez terminu lub zwykły briefing';
  end if;
  -- Ponowione zgłoszenie przejmuje istniejący wpis roboczy. Nie ma drugiego INSERT.
  insert into public.briefings (event_id, content, status, trigger_type)
    values ('retention-2', '', 'przetwarzanie', 'webhook') returning id into note_id;
  update public.briefings set webhook_expires_at = statement_timestamp() - interval '1 second' where id = note_id;
  insert into public.briefings (event_id, content, trigger_type) values ('retention-3', 'Kolejna notatka', 'webhook');
  if not exists (select 1 from public.briefings where id = note_id and status = 'przetwarzanie'
      and webhook_expires_at is null) then
    raise exception 'Zaległy wpis roboczy nie może utracić możliwości wznowienia';
  end if;
  update public.briefings set created_at = clock_timestamp(), sources = '{"type":"test"}' where id = note_id;
  update public.briefings set status = 'ok', content = 'Po wznowieniu'
    where id = note_id returning webhook_expires_at into expires_at;
  if expires_at is null or expires_at not between started_at + interval '30 days' and clock_timestamp() + interval '30 days' then
    raise exception 'Po wznowieniu przerwanej operacji notatka powinna otrzymać nowy termin';
  end if;
  raise notice 'Po terminie znika treść nowego zdarzenia, klucz pozostaje. Wcześniejsze i zwykłe wpisy są bez zmian.';
  raise notice 'Po wznowieniu i ukończeniu pracy termin jest liczony od nowa.';
end;
$$;
reset role;

rollback;
