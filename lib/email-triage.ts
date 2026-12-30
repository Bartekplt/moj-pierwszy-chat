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

export type TriageResult = TriageItem & { previous?: TriagedEmail };

export function isTriageBatch(items: unknown): items is TriageItem[] {
  if (!Array.isArray(items) || !items.length || items.length > triageMailLimit) return false;
  const seen = new Set<number>();
  return items.every(item => {
    const number = item?.number;
    if (!Number.isInteger(number) || number < 1 || number > items.length || seen.has(number)) return false;
    seen.add(number);
    if (!("email" in item)) return typeof item.error === "string" && item.error.trim() !== "";
    const email = item.email;
    return email && triageCategories.includes(email.category) && triagePriorities.includes(email.priority) &&
      [email.sender, email.subject, email.reason, email.draft].every(value => typeof value === "string" && value.trim()) &&
      Array.isArray(email.sources) && email.sources.every((source: unknown) => typeof source === "string");
  });
}

// Kolejność zależy od priorytetu. Numer wskazuje tę samą wiadomość w niezmienionym tekście.
export function updateTriage(previous: TriageResult[], incoming: TriageItem[]): TriageResult[] {
  return incoming.map(item => {
    if ("email" in item) return item;
    const last = previous.find(row => row.number === item.number);
    const saved = last && ("email" in last ? last.email : last.previous);
    return saved ? { ...item, previous: saved } : item;
  });
}

export function summarizeTriage(items: TriageItem[]) {
  const analyzed = items.filter(item => "email" in item);
  return {
    completed: analyzed.length,
    missing: items.length - analyzed.length,
    priorities: analyzed.length ? triagePriorities.map(priority => ({
      priority,
      count: analyzed.filter(item => item.email.priority === priority).length,
    })) : [],
  };
}
