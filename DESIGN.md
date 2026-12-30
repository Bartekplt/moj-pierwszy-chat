# Boguś Design System

> Zajmij się strategią, resztę zrobię ja

Specjalista e-commerce przychodzi z konkretnym zadaniem. W kilka sekund powinien rozpoznać, gdzie jest, co może zrobić i gdzie znajdzie wynik. Kiedy porównuje oferty, liczy się czytelność różnic. Kiedy odpisuje klientowi, najwięcej miejsca potrzebuje na tekst odpowiedzi.

[PRODUKT.md](PRODUKT.md) opisuje, komu i w czym pomaga Boguś. Tutaj znajdziesz zasady projektowania ekranów. Wartości zmiennych odczytuj z plików CSS wskazanych poniżej. Stosuj zasady w zakresie bieżącego zadania i zachowuj wygląd pozostałych ekranów.

## Cztery zasady

| Inspiracja | Decyzja dla Bogusia | Pytanie przy odbiorze |
| --- | --- | --- |
| Apple | Jedna najważniejsza czynność w danym kroku. Hierarchię budują wielkość tekstu, wyrównanie i wolne miejsce. | Czy po otwarciu widzę, od czego zacząć? |
| Microsoft Fluent 2 | Wspólna skala co 4 px. Etykieta stoi bliżej własnego pola niż kolejnej grupy. | Czy bez ramek widać, co do czego należy? |
| IBM Carbon | Najpierw wynik i okres, dalej zmiana w czasie i szczegóły. Wyjaśnij braki w pomiarach. | Czy potrafię odróżnić zero od braku danych? |
| Boguś | Ciepły papier, terakota, DM Sans, autorskie ilustracje i naturalna polszczyzna. | Czy przykład dotyczy prawdziwej pracy w sklepie? |

## 1. Marka i język

- Pisz **Boguś**, z polskim „ś”. Znak to litera B w dymku rozmowy. Użyj [Mark](app/brand-mark.tsx). W małej skali wzorem jest [ikona](app/icon.svg). Nie dodawaj kolejnych wersji znaku.
- Ilustracja wyjaśnia zadanie. Zegar, koperta i wykres na [stronie powitalnej](app/landing.tsx) oraz [sceny rolki](app/rolka/art.tsx) pokazują kierunek. Zachowaj proste kontury, pastelowe plamy i czytelny pierwszy plan. Pomiń motywy roślinne, roboty, magiczne iskry i ozdobne poświaty wokół każdej karty.
- Mów do jednej osoby. Zacznij od czasownika i nazwij efekt. „Wklej wiadomość klienta”, „Przygotuj odpowiedź”, „Porównaj oferty”. Używaj tej samej nazwy czynności w menu, tytule i instrukcji.
- Opisuj wyłącznie funkcje potwierdzone w aplikacji. Boguś tworzy teksty i grafiki, przygotowuje szkice odpowiedzi i porównuje konkurencję. Szkic do sprawdzenia nie oznacza wysłanej wiadomości.
- Zachowaj hasło z początku dokumentu. Wspólne przykładowe pytanie pobieraj z [example-question.ts](app/example-question.ts). Przykłady wyraźnie podpisuj. Nie prezentuj danych pokazowych jako wyników konta.

## 2. Kolor i światło

[app/brand.module.css](app/brand.module.css) zawiera paletę `.palette`. Używaj nazw według ich roli, np. `color: var(--ink)`. Poniższe próbki pomagają rozpoznać paletę. W komponentach nie przepisuj wartości szesnastkowych.

| Rola | Zmienna CSS | Jasny | Ciemny |
| --- | --- | --- | --- |
| Tło strony | `--paper` | `#fcf9f6` | `#1d191f` |
| Powierzchnia panelu lub pola | `--surface` | `#fffefd` | `#28232b` |
| Tekst główny | `--ink` | `#29232c` | `#faf4ef` |
| Podpis i objaśnienie | `--muted` | `#605762` | `#cec4cc` |
| Główna akcja i link | `--accent` | `#ae4024` | `#ffa587` |
| Tekst na głównej akcji | `--on-accent` | `#fffefd` | `#341b14` |
| Delikatne wyróżnienie | `--accent-soft` | `#f9ebe2` | `#462d29` |
| Tekst wyróżnienia | `--accent-ink` | `#91301a` | `#ffb79c` |
| Słupki wykresu i tokeny wejściowe | `--bar` | `#c46c49` | `#c17a60` |
| Tokeny wyjściowe, słupki w kropki | `--output-bar` | `#614579` | `#d6befc` |
| Ilustracja, brzoskwinia | `--peach` | `#ffc9a9` | `#784639` |
| Ilustracja, lila | `--lilac` | `#e5dcf1` | `#40344e` |

- Jeden wyrazisty akcent na grupę działań. Po najechaniu na główny przycisk łącz `--accent-hover` z `--on-accent`. Dla drugiego przycisku zestaw `--accent-ink` z `--surface` lub `--accent-soft`. Kolor tekstu dobieraj do powierzchni także w ciemnym motywie.
- `--line` oddziela treści, `--control-line` wyznacza granicę pola, `--focus` wskazuje element wybrany klawiaturą. Do komunikatu o błędzie użyj zestawu `--error-bg`, `--error-line` i `--error-ink`.
- Tło strony korzysta z `--page-glow`. Najpierw grupuj treść odstępem. Użyj `--shadow` tylko tam, gdzie odrębna powierzchnia pomaga rozpoznać panel. Unikaj kart w kartach.
- Zachowaj tryby systemowy, jasny i ciemny oraz wybór motywu przed pierwszym wyświetleniem strony. Korzystaj z [ThemeSwitch](app/theme-switch.tsx) i [istniejącej inicjalizacji](app/theme.ts). Nową rolę koloru dopisuj w jednym miejscu jako parę `light-dark()` dopiero po sprawdzeniu obecnej palety.

## 3. Typografia, rytm i wymiary

[app/layout.tsx](app/layout.tsx) wczytuje lokalny DM Sans. [app/globals.css](app/globals.css) określa skalę. Interlinia tekstu wynosi 1,55, nagłówków zwykle 1,2. Jeden `h1` na ekran, kolejne poziomy zgodnie ze strukturą treści. Zachowuj polskie znaki przy zawijaniu i powiększeniu.

| Zmienna | Rozmiar przy bazie 16 px | Zastosowanie |
| --- | --- | --- |
| `--text-title` | 30–44 px | Tytuł strony roboczej |
| `--text-section` | 18–22 px | Nagłówek sekcji lub wykresu |
| `--text-lead` | 18 px | Krótkie wprowadzenie |
| `--text-body` | 16 px | Treść, pole, polecenie |
| `--text-small` | 14 px | Opis pomocniczy, metadane |
| `--text-caption` | 13 px | Krótki podpis, źródło |

Nagłówek powitalny i plansze rolki mają własną skalę zależną od szerokości. Na stronach roboczych pierwszeństwo ma treść zadania. Dłuższy opis utrzymuj w okolicach 60–70 znaków w wierszu.

| Odstęp | Zmienne | Kiedy |
| --- | --- | --- |
| 4, 8 px | `--space-1`, `--space-2` | Ikona z podpisem, etykieta z polem |
| 12, 16 px | `--space-3`, `--space-4` | Elementy jednej grupy, sąsiednie pola |
| 20, 24 px | `--space-5`, `--space-6` | Grupy i podsekcje |
| 32, 40 px | `--space-8`, `--space-10` | Główne sekcje |

Użyj `--page-gutter` na krawędziach strony, `--title-space` wokół tytułu oraz `--panel-padding` wewnątrz panelu. Standardowa kontrolka ma minimalną wysokość `--control-height` (46 px) i promień `--control-radius` (12 px). Panel ma `--panel-radius` (20 px). Dopasuj wysokość do zawijającego się tekstu. Skala dotyczy układu, nie grubości linii, optycznych korekt ikon ani płynnych wymiarów.

## 4. Wspólne elementy i ich zachowanie

| Element | Wzorzec i decyzja |
| --- | --- |
| Nagłówek | [WorkspaceHeader](app/workspace-header.tsx) i `.workspace-title` na stronach roboczych. Zapewnij powrót do czatu tam, gdzie jest dostępny. |
| Nawigacja | [PageLink](app/page-link.tsx) dla przejść między stronami z informacją o wczytywaniu. Link prowadzi pod adres, przycisk wykonuje czynność. |
| Akcje | Główny przycisk wskazuje następny krok. `button.secondary` dla alternatywy. Potwierdzenie ryzykownej akcji nazywa skutek i pozwala anulować. |
| Pole | Widoczna etykieta, przykład w razie potrzeby, błąd przy polu. Powiąż podpowiedź z polem. Zachowuj wpisaną treść po błędzie, o ile jest to bezpieczne. |
| Wybór | Użyj `aria-pressed` dla przełącznika, `aria-selected` dla karty lub `aria-current` dla aktywnego linku. W przełącznikach tekstowych i menu panelu podkreśl wybraną opcję jak „7 dni” w statystykach, aby dało się ją rozpoznać również bez koloru. |
| Okno dialogowe | Wzorem jest [podgląd rolki](app/reel-preview.tsx). Zapewnij nazwę, widoczne zamknięcie, Escape, obsługę tabulatorem wewnątrz okna i powrót do elementu otwierającego. |

Dla każdego działania sieciowego zaprojektuj odpowiednie stany. Poniższe zdania to przykłady do dopasowania do realnego działania.

| Stan | Co widać | Przykład |
| --- | --- | --- |
| Pierwsze użycie | Powód pustego widoku i prosty krok | „Nie masz jeszcze rozmów. Zadaj pierwsze pytanie.” |
| Brak wyników po filtrowaniu | Informacja o filtrze i sposób zmiany | „Brak wyników. Zmień zakres dat.” |
| Trwa praca | Krótki status, ochrona przed ponownym wysłaniem | „Przygotowuję odpowiedź…” |
| Sukces | Wynik, ewentualnie następny krok | „Szkic gotowy. Sprawdź go przed wysłaniem.” |
| Błąd | Co się nie udało i co można zrobić | „Nie udało się wczytać historii. Spróbuj ponownie.” |

Korzystaj z `.status`, `.error` i [obsługi błędów strony](app/error.tsx). Aktualizacje ogłaszaj przez `role="status"`, pilne błędy przez `role="alert"`. Nie wyświetlaj odpowiedzi serwera, śladów wykonania ani sekretów.

## 5. Różne ekrany, wspólne zasady

- **Powitanie.** Hasło, jedno zdanie, „Zacznij za darmo” i drugoplanowe „Zobacz, jak działa Boguś”. Przykład rozmowy pokazuje wynik. Przy 360 px główny przycisk powinien pozostać widoczny od razu. Zmieniaj układ sekcji stosownie do treści.
- **Rolka.** Obraz 9:16, 15 sekund, zawsze jasny, także w oknie i po najechaniu. Otoczenie respektuje motyw strony. Zachowaj czytelność ostatniej planszy i przejście do rejestracji z okna.
- **Logowanie i czat.** Krótki formularz z jasnym rozróżnieniem rejestracji i logowania. W czacie daj miejsce rozmowie i polu wiadomości. W pustym czacie pokaż jeden przykład „Co łączy firmy A, B i C?”.
- **Misje, briefing i baza wiedzy.** Najpierw nazwij rezultat. Przy polu wyjaśnij, czego potrzeba do startu. Po zakończeniu pokaż wynik i dostępne czynności. Rozróżnij brak materiałów, wczytywanie i nieudaną próbę.
- **Statystyki i administracja.** Zachowaj odrębność [statystyk użytkownika](app/statystyki/charts.tsx) i [panelu administratora](app/admin/dashboard/page.tsx). Współdziel zasady prezentacji, zachowaj zakres danych i uprawnienia każdego ekranu.

### Liczby i wykresy

1. Wskaż nazwę, wartość, jednostkę, okres i właściwe źródło. Liczby formatuj po polsku, wyrównuj w kolumnach i stosuj cyfry tabelaryczne. Przybliżoną kwotę oznacz „szacunek” i podaj walutę.
2. Przełącznik czasu zmienia wszystkie powiązane wyniki, osie i podpisy razem. Obecne okresy to 7, 14 i 30 dni w `/statystyki` oraz 7 i 30 dni w `/admin/dashboard`. W panelu zachowaj cztery główne metryki oraz odrębny licznik zadań z zapisanym wynikiem.
3. **0** oznacza potwierdzony brak aktywności. **Brak danych** oznacza brak pomiaru. **Niepełne dane** oznaczają sumę znanych wartości z opisem braków. Gdy wiadomo, ilu wywołań nie wyceniono, podaj liczbę obok kosztu. Nie łącz linią punktów przez lukę pomiarową.
4. Odseparuj tokeny wejściowe od wyjściowych w miejscach, które pokazują ten podział. Serie rozróżniaj również nazwą i kształtem. Zapewnij odczyt dokładnych wartości bez najechania myszą, np. w tabeli „Dane dzień po dniu”.
5. Na telefonie układaj wykresy jeden pod drugim. Szeroką tabelę przewijaj we własnym, opisanym obszarze. Zachowaj nagłówki i dostęp z klawiatury.

## 6. Dostępność i ruch

- Zapewnij kontrast tekstu co najmniej 4,5:1. Dla dużego tekstu (24 px lub od 18,66 px przy pogrubieniu) i istotnych elementów graficznych minimum wynosi 3:1. Zmierz także tekst na tle gradientu i po najechaniu.
- Zachowaj widoczne `:focus-visible`, logiczną kolejność przejść i dostępne nazwy przycisków z samą ikoną. Dla nowych samodzielnych przycisków dotykowych celuj w obszar co najmniej 44 × 44 px. Ikona może być mniejsza.
- Prowadź wzrok krótkim przesunięciem i zmianą przezroczystości. Na powitaniu główny ruch to pisząca się rozmowa. Tekst pozostaje dostępny bez animacji. Dla `prefers-reduced-motion: reduce` zapewnij spokojny, czytelny wariant bez zbędnego ruchu.
- Przy 360 px nie może przewijać się w poziomie cała strona. Zawijaj długie nazwy, adresy i przyciski. Sprawdź też układ po powiększeniu do 200% oraz dostęp do pola i akcji przy otwartej klawiaturze ekranowej.

## 7. Odbiór zmiany

Przed edycją znajdź najbliższy istniejący wzorzec. Nową zasadę wspólną dodaj do tego dokumentu razem z uzasadnieniem i przykładem użycia. Wyjątki lokalne opisz przy ich zastosowaniu. Nie zmieniaj reguł tylko po to, aby ukryć odstępstwo.

- [ ] Użytkownik rozpozna następny krok. Nazwy i komunikaty są krótkie i prawdziwe.
- [ ] Zastosowano wspólne elementy, rozmiary i kolory. Sprawdzono kontrast obu motywów.
- [ ] Sprawdzono odpowiednie stany, klawiaturę, powiększenie, ograniczony ruch i szerokości 360, 768 oraz 1280 px.
- [ ] Zmiana wspólnego elementu została obejrzana także na innym ekranie, który go używa.
- [ ] Podano wyniki kontroli i wyraźnie wskazano niewykonane próby.

Procedurę dla Codex i polecenie kontroli palety zawiera [skill Boguś Design System](.agents/skills/bogus-design/SKILL.md).
