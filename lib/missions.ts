type MissionField = {
  id: string;
  label: string;
  placeholder: string;
  maxLength: number;
  hint?: string;
  optional?: boolean;
  rows?: number;
};

type MissionSection = {
  id: string;
  title: string;
  format: "sentences" | "points" | "cited-facts";
  min: number;
  max: number;
};

export type MissionDisplay = {
  id: string;
  name: string;
  description: string;
  fields: readonly MissionField[];
} & (
  | { kind: "report"; sections: readonly MissionSection[] }
  | { kind: "comparison" }
  | { kind: "inventory"; tools: string; resultFormat: string; control: string }
);

export type MissionDefinition = MissionDisplay & { instructions: string };

export const comparisonCompanyFields = ["company1", "company2", "company3"] as const;
export type ComparisonCompanies = [string, string, string];
export const comparisonCriteriaHint = "Wpisz od 2 do 5 kryteriów oddzielonych przecinkami.";

export function parseComparisonCriteria(value: string) {
  const criteria = value.split(",").map((criterion) => criterion.trim());
  return criteria.length >= 2 && criteria.length <= 5 && criteria.every(Boolean) ? criteria : null;
}

export const inventoryMissionId = "uzupelnienie-zapasow";
export const inventoryProductLimit = 10;
export const inventoryInputLimit = 4_000;
export const inventoryMissingData = "brak danych";
export const inventoryNoSales = "brak sprzedaży w ostatnich 14 dniach";
export const inventoryColumns = ["Produkt", "Dostępny zapas", "Dni do wyczerpania", "Data dostawy", "Ile sztuk zabraknie do dostawy", "Status"] as const;

export const missions: readonly MissionDefinition[] = [
  {
    id: "raport",
    kind: "report",
    name: "Raport",
    description: "Przeszukuje internet i zbiera najważniejsze informacje w krótkim raporcie ze źródłami.",
    fields: [{ id: "topic", label: "Temat", placeholder: "Np. Kiedy można obserwować Perseidy?", maxLength: 200 }],
    sections: [
      { id: "summary", title: "Podsumowanie", format: "sentences", min: 3, max: 3 },
      { id: "facts", title: "Fakty", format: "cited-facts", min: 4, max: 6 },
      { id: "conclusions", title: "Wnioski", format: "points", min: 2, max: 3 },
      { id: "gaps", title: "Czego nie udało się ustalić", format: "points", min: 0, max: 5 },
    ],
    instructions: [
      "Napisz po polsku krótki raport na podany temat, używając wyłącznie ustaleń z wyszukiwania.",
      "Podsumowanie to trzy pełne zdania. W sekcji Fakty podaj od czterech do sześciu potwierdzonych informacji.",
      "Wnioski to dwa lub trzy punkty zawierające wyłącznie interpretację podanych faktów. Nie powtarzaj faktów ani nie dodawaj nowych informacji.",
      "W sekcji Czego nie udało się ustalić wskaż istotne braki i nierozstrzygnięte rozbieżności. Jeśli ich nie było, pozostaw tę sekcję pustą.",
    ].join(" "),
  },
  {
    id: "porownanie-trzech-firm",
    kind: "comparison",
    name: "Porównanie trzech firm",
    description: "Porównuje trzy firmy lub produkty według tych samych kryteriów i wskazuje wybór, jeśli źródła na to pozwalają.",
    fields: [
      ...comparisonCompanyFields.map((id, index) => ({
        id, label: `Firma lub produkt ${index + 1}`, placeholder: "Podaj nazwę", maxLength: 200,
      })),
      { id: "criteria", label: "Kryteria", placeholder: "Np. cena, okres próbny, język polski", maxLength: 500, hint: comparisonCriteriaHint },
      { id: "audience", label: "Dla kogo wybieramy", placeholder: "Np. dla trzyosobowego biura z małym budżetem", maxLength: 300, optional: true, hint: "Opcjonalnie. Wpisz potrzeby i ograniczenia, które mają wpłynąć na wybór." },
    ],
    instructions: [
      "Porównaj trzy wskazane firmy lub produkty po polsku według podanych kryteriów.",
      "Rozdziel informacje o różnych firmach, produktach i wariantach. Zachowaj jednostki, walutę oraz warunki podane w źródłach.",
      "Podawaj tylko sprawdzone informacje. Brak wyniku wyszukiwania lub częściowe dane nie oznaczają zera ani braku funkcji.",
    ].join(" "),
  },
  {
    id: inventoryMissionId,
    kind: "inventory",
    name: "Uzupełnienie zapasów",
    description: "Wskazuje produkty, których może zabraknąć przed dostawą, na podstawie zapasu i sprzedaży z ostatnich 14 dni.",
    fields: [{
      id: "inventory",
      label: "Dane produktów",
      placeholder: "Data sprawdzenia: DD.MM.RRRR\nProdukt | Dostępne sztuki | Sprzedane sztuki w ostatnich 14 dniach | Przewidywana data dostawy",
      hint: `Wklej datę sprawdzenia i do ${inventoryProductLimit} produktów. Dane w każdym wierszu oddziel znakiem |. Nieznane wartości oznacz jako „${inventoryMissingData}”.`,
      maxLength: inventoryInputLimit,
      rows: 12,
    }],
    instructions: [
      "Oblicz kalkulatorem średnią dzienną sprzedaż, dzieląc sprzedaż z ostatnich 14 dni przez 14.",
      "Podziel dostępne sztuki przez średnią dzienną sprzedaż i porównaj wynik z liczbą dni od daty sprawdzenia do dostawy.",
      "Oszacuj sprzedaż do dnia dostawy, zaokrąglij ją w górę do pełnej sztuki i odejmij dostępny zapas. Jeżeli zapas pokrywa prognozę, wpisz 0.",
      `Zacznij od produktów, których może zabraknąć przed dostawą. Nieznane wartości oznacz jako „${inventoryMissingData}”.`,
      "Przy zerowej sprzedaży wpisz „brak sprzedaży w ostatnich 14 dniach” i pomiń szacunek.",
    ].join(" "),
    tools: "Kalkulator używa wyłącznie wklejonych danych.",
    resultFormat: "Tabela z zapasem, liczbą dni do wyczerpania, datą dostawy, prognozowanym brakiem sztuk i statusem. Najpilniejsze pozycje są na górze.",
    control: "Przed zamówieniem sprawdź rezerwacje magazynowe, termin dostawy i wpływ promocji lub chwilowego braku produktu na dane o sprzedaży.",
  },
];

export type MissionSource = { url: string; title: string };

export type MissionReportItem = string | { text: string; source: number };

export type InventoryRow = {
  product: string;
  stock: number | null;
  days: number | null;
  delivery: string | null;
  shortage: number | null;
  status: string;
};

export type InventoryMissionResult = {
  status: "inventory";
  checkedOn: string;
  rows: InventoryRow[];
  control: string;
};

export type InventoryRun = {
  id: string;
  createdAt: string;
  input: string | null;
  result: InventoryMissionResult | string | null;
};

export type MissionResult =
  | { status: "done"; sections: Record<string, MissionReportItem[]>; sources: MissionSource[] }
  | { status: "no-sources"; message: string }
  | InventoryMissionResult
  | {
    status: "comparison";
    companies: ComparisonCompanies;
    rows: { criterion: string; cells: (string | null)[] }[];
    recommendation: { company: string | null; reason: string };
    warning?: string;
    sources: MissionSource[];
  };

export type CompletedMissionResult = MissionResult & { completedAt: string };
