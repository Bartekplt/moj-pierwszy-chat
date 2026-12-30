---
name: bogus-design
description: >-
  Projektuj, zmieniaj i sprawdzaj interfejs aplikacji Boguś zgodnie z jej DESIGN.md.
  Stosuj przy każdej zmianie widocznej dla użytkownika Bogusia, także przy edycji
  pojedynczego tekstu, formularza, CSS, motywu, nawigacji, animacji, wykresu,
  strony powitalnej, czatu, rolki lub panelu administratora. Obejmuje również
  przegląd UX, dostępność i ocenę zrzutów ekranu tego projektu.
---

# Boguś Design System

## Przed pracą

1. W katalogu głównym Bogusia przeczytaj `PRODUKT.md`, `AGENTS.md`, `package.json` i `DESIGN.md`. Korzystaj z aktualnych plików w tym projekcie. Przy samej ocenie wskaż ustalenia bez edycji. Gdy zadanie nie wpływa na interfejs, zakończ tę kontrolę i kontynuuj właściwe zadanie.
2. Określ użytkownika, jego najważniejszą czynność, widoczny rezultat i granice zmiany. Sprawdź również komunikaty, które trafiają do widoku z serwera. Wyszukaj miejsca użycia wspólnego elementu. Nie zmieniaj logowania, uprawnień, limitów ani sposobu liczenia danych w ramach pracy nad wyglądem.
3. Otwórz `app/globals.css`, `app/brand.module.css` i najbliższy istniejący widok. Przed zmianą wyglądu obejrzyj go w przeglądarce, jeśli jest dostępna. Do porównań używaj bezpiecznych danych przykładowych. Nie zapisuj w repozytorium zrzutów z danymi użytkowników.

## Podczas zmiany

- Dobierz wzorce z sekcji 1–5 w `DESIGN.md`. Najpierw wykorzystaj wspólne komponenty i zmienne. Sprawdź, jak ogólne style wpływają na przyciski i pola w danym widoku, także po najechaniu i przy obsłudze klawiaturą.
- Uwzględnij stany właściwe dla zadania. Przy zmianie danych na ekranie porównaj ze źródłem okres, jednostki, zero, brak pomiaru i częściowy wynik. Przy edycji samego tekstu sprawdź prawdziwość obietnicy, polszczyznę i zawijanie.
- Wprowadzaj najmniejszą zmianę, która realizuje zadanie. Gdy użytkownik wybiera wyjątek od zasad, ogranicz go do uzgodnionego miejsca i opisz w podsumowaniu. Nie poprawiaj przy okazji pozostałych stron.

## Przed oddaniem

1. Z katalogu głównego projektu wykonaj `node .agents/skills/bogus-design/scripts/check-contrast.mjs`. Skrypt czyta wybrane pary z palety w obu motywach. Nie ocenia końcowego wyglądu z gradientami, przezroczystością ani lokalnych nadpisań. Sprawdź je w przeglądarce. Nie obniżaj progów testu.
2. Przejdź przez sekcje 6 i 7 w `DESIGN.md`. Porównaj zmieniony ekran przed i po zmianie w jasnym i ciemnym motywie przy 360, 768 i 1280 px. Sprawdź przełączenie i odświeżenie motywu, klawiaturę, dotyk, długi tekst, powiększenie, ograniczony ruch i właściwe stany. Przy zmianie wspólnego elementu sprawdź dodatkowo inny ekran. Nie omijaj zabezpieczeń, żeby obejrzeć chronioną stronę.
3. Przejrzyj różnice i nowe pliki. Usuń regresje wprowadzone własną zmianą. Po edycji uruchom `npm run build` i odpowiednie testy. Zastane problemy poza zakresem zgłoś oddzielnie. Gdy nie można było czegoś sprawdzić, wskaż to wprost.
4. Podsumuj po polsku w trzech punktach. Opisz zakres i decyzje, wyniki wraz z ograniczeniami oraz sposób sprawdzenia w przeglądarce. Przy samym przeglądzie podaj konkretne miejsca, problem i jego skutek dla użytkownika.
