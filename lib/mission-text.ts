import { inventoryColumns, inventoryMissingData, inventoryNoSales, type CompletedMissionResult, type InventoryRow, type MissionDisplay, type MissionSource } from "./missions.ts";

const completionTime = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "long", timeStyle: "short", timeZone: "Europe/Warsaw",
});

export function formatMissionCompletion(completedAt: string) {
  return completionTime.format(new Date(completedAt));
}

function sourcesText(sources: MissionSource[], numbered: boolean) {
  return [
    "Źródła",
    ...sources.map(({ url, title }, index) => `${numbered ? `[${index + 1}]` : "-"} ${title} — ${url}`),
  ].join("\n");
}

const dayFormat = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 2 });

export function formatInventoryRow(row: InventoryRow) {
  return [
    row.product,
    row.stock?.toString() ?? inventoryMissingData,
    row.days === null ? (row.status === inventoryNoSales ? "—" : inventoryMissingData) : dayFormat.format(row.days),
    row.delivery ?? inventoryMissingData,
    row.shortage?.toString() ?? inventoryMissingData,
    row.status,
  ];
}

export function missionResultText(mission: MissionDisplay, result: CompletedMissionResult) {
  const blocks = [mission.name];
  if (result.status === "inventory") {
    blocks.push(`Data sprawdzenia ${result.checkedOn}`);
    blocks.push([
      inventoryColumns.join(" | "),
      ...result.rows.map((row) => formatInventoryRow(row).join(" | ")),
    ].join("\n"));
    blocks.push(result.control);
  } else if (result.status === "comparison") {
    if (result.warning) blocks.push(result.warning);
    blocks.push([
      ["Kryterium", ...result.companies].join(" | "),
      ...result.rows.map(({ criterion, cells }) => [criterion, ...cells.map((cell) => cell ?? "brak danych")].join(" | ")),
    ].join("\n"));
    const { company, reason } = result.recommendation;
    blocks.push(["Rekomendacja", ...(company ? [company] : []), reason].join("\n"));
    blocks.push(result.sources.length ? sourcesText(result.sources, false) : "Źródła\nWyszukiwanie nie zwróciło żadnych źródeł.");
  } else if (result.status === "no-sources") {
    blocks.push(`Czego nie udało się ustalić\n${result.message}`);
  } else if (mission.kind === "report") {
    for (const { id, title, format } of mission.sections) {
      const items = result.sections[id].map((item) => typeof item === "string" ? item : `${item.text} [${item.source}]`);
      const body = format === "sentences" ? items.join(" ") : items.map((item) => "- " + item).join("\n");
      blocks.push(`${title}\n${body || "Nie odnotowano braków w zebranych danych."}`);
    }
    blocks.push(sourcesText(result.sources, true));
  }
  blocks.push(`Wykonano ${formatMissionCompletion(result.completedAt)} (czas polski)`);
  return blocks.join("\n\n");
}
