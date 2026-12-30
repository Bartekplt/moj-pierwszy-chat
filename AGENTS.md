<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Boguś Design System

- Każde zadanie zacznij od przeczytania `PRODUKT.md`. Przed zmianą sprawdź, czy wpłynie na to, co użytkownik widzi, czyta lub obsługuje.
- Przy każdej takiej zmianie i ocenie interfejsu użyj skilla `$bogus-design` oraz przeczytaj `DESIGN.md`. Jeśli skilla nie ma na liście, otwórz bezpośrednio `.agents/skills/bogus-design/SKILL.md` i wykonaj jego instrukcje.
- Przed oddaniem pracy ponownie sprawdź zakres zmian i zgodność z zasadami. Przy zadaniach bez wpływu na interfejs zachowaj dotychczasowy wygląd. Sam przegląd nie upoważnia do edycji.

## Zasady dostępu

- Tabela `briefings` jest świadomym wyjątkiem. Odczyt i zapis wykonuje wyłącznie serwer z kluczem Supabase secret. Rozmowy, wiadomości i profile nadal korzystają z sesji użytkownika.
- Endpointy automatyzacji są świadomym wyjątkiem. Najpierw sprawdzają własny sekret w nagłówku `Authorization`. Endpointy dla użytkowników najpierw sprawdzają sesję. Odmowa dostępu zwraca `401` przed wywołaniem modelu.
- Notatki zapisujemy i odczytujemy w tabeli `notes` przez klienta Supabase zweryfikowanej sesji użytkownika. Właściciela zapisu ustala baza z sesji, a RLS ogranicza dostęp do własnych wierszy. Notatek nie przechowujemy w pamięci serwera ani nie używamy do nich klucza secret.
- Tabela `api_usage` jest świadomym wyjątkiem od używania sesji do zapisu. Po weryfikacji sesji serwer z kluczem Supabase secret rezerwuje wywołanie przez `reserve_metered_api_usage`, a po odpowiedzi uzupełnia ten sam wiersz danymi AI SDK. Limity na godzinę i dzień są wspólne dla płatnych funkcji użytkownika. Dzień zaczyna się o północy w strefie Europe/Warsaw. Limity nie obejmują crona ani webhooka.
- Tabelę `security_events` czyta i zapisuje wyłącznie serwer z kluczem Supabase secret. Powody zdarzeń mają ustalone komunikaty bez treści rozmów i dokumentów. Limity logujemy nie częściej niż raz na 10 minut na osobę i rodzaj.
- Panel `/admin/security` odczytuje dane dopiero po serwerowej weryfikacji zalogowanej osoby i jej adresu e-mail z `ADMIN_EMAILS`.
