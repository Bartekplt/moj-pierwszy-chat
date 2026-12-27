export const triageMailLimit = 10;
export const triageBatchLength = 125_000;

export const triageCategories = [
  "produkty i oferta",
  "zamówienia i dostawa",
  "płatności i faktury",
  "zwroty i reklamacje",
  "inne",
] as const;

export const triagePriorities = ["wysoki", "średni", "niski"] as const;

export type TriagedEmail = {
  sender: string;
  subject: string;
  category: typeof triageCategories[number];
  priority: typeof triagePriorities[number];
  reason: string;
  draft: string;
  sources: string[];
};

export type TriageItem = { number: number } & ({ email: TriagedEmail } | { error: string });
