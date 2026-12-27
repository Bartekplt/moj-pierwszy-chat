import { inventoryMissingData, inventoryNoSales, inventoryProductLimit, type MissionDefinition, type MissionResult } from "../missions.ts";
import { calculate } from "./chat-tools.ts";

const dayMilliseconds = 86_400_000;

export class InventoryInputError extends Error {}

function dateValue(text: string) {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/u.exec(text);
  if (!match) return null;
  const [, day, month, year] = match;
  const iso = `${year}-${month}-${day}`;
  const time = Date.parse(iso + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === iso ? time : null;
}

function quantity(text: string) {
  if (!/^\d+$/u.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
}

function isMissing(text: string) {
  return /^(?:brak danych|do sprawdzenia|[-–—])?$/iu.test(text);
}

function calculateNumber(operacja: Parameters<typeof calculate>[0]["operacja"], a: number, b: number) {
  const result = calculate({ operacja, a, b });
  return "wynik" in result ? result.wynik : null;
}

export function runInventoryMission(
  mission: Extract<MissionDefinition, { kind: "inventory" }>, input: string,
): Extract<MissionResult, { status: "inventory" }> {
  const [dateLine, ...lines] = input.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  if (!dateLine) throw new InventoryInputError("Wklej datę sprawdzenia i co najmniej jeden wiersz z danymi produktu.");
  const checkedOn = dateLine.replace(/^Data sprawdzenia:\s*/iu, "");
  const checkDate = dateValue(checkedOn);
  if (checkDate === null) throw new InventoryInputError("W pierwszym wierszu wpisz poprawną datę sprawdzenia w formacie DD.MM.RRRR, a pod nią wklej dane produktów.");

  const records = /^produkt\s*\|\s*dostępne sztuki\s*\|/iu.test(lines[0] ?? "") ? lines.slice(1) : lines;
  if (!records.length) {
    throw new InventoryInputError("Pod datą dopisz co najmniej jeden wiersz produktu z nazwą, zapasem, sprzedażą z 14 dni i datą dostawy. Oddziel kolumny znakiem |.");
  }
  if (records.length > inventoryProductLimit) throw new InventoryInputError(`Skróć listę do ${inventoryProductLimit} produktów.`);

  const rows = records.map((line, index) => {
    const cells = line.split("|").map((cell) => cell.trim());
    if (cells.length !== 4 || !cells[0]) {
      throw new InventoryInputError(`Wiersz produktu ${index + 1} musi mieć cztery kolumny oddzielone znakiem |. Wpisz nazwę w pierwszej kolumnie.`);
    }

    const [product, stockText, salesText, deliveryText] = cells;
    const stock = quantity(stockText);
    const sold = quantity(salesText);
    const deliveryDate = dateValue(deliveryText);
    const invalidStock = stock === null && !isMissing(stockText);
    const invalidSales = sold === null && !isMissing(salesText);
    if (invalidStock || invalidSales) {
      const field = invalidStock ? "dostępny zapas" : "sprzedaż z ostatnich 14 dni";
      throw new InventoryInputError(`W wierszu produktu ${index + 1} podaj ${field} jako nieujemną liczbę całkowitą lub wpisz „${inventoryMissingData}”.`);
    }
    if (deliveryDate === null && !isMissing(deliveryText)) {
      throw new InventoryInputError(`W wierszu produktu ${index + 1} wpisz datę dostawy w formacie DD.MM.RRRR lub „${inventoryMissingData}”.`);
    }
    const delivery = deliveryDate === null ? null : deliveryText;
    const rate = sold === null || sold === 0 ? null : calculateNumber("podziel", sold, 14);
    const days = stock === null || rate === null ? null : calculateNumber("podziel", stock, rate);
    const untilDelivery = deliveryDate === null || deliveryDate < checkDate
      ? null : calculateNumber("podziel", deliveryDate - checkDate, dayMilliseconds);
    let shortage = null;
    if (stock !== null && sold !== null && untilDelivery !== null) {
      // Najpierw pomnóż liczby całkowite, żeby nie zaokrąglić w górę błędu średniej.
      const scaledSales = calculateNumber("pomnoz", sold, untilDelivery);
      if (scaledSales !== null && Number.isSafeInteger(scaledSales)) {
        const demand = calculateNumber("podziel", scaledSales, 14);
        if (demand !== null) shortage = Math.max(0, Math.ceil(demand) - stock);
      }
    }

    let priority = 2;
    let status = deliveryDate !== null && deliveryDate < checkDate ? "do sprawdzenia — data dostawy minęła" : inventoryMissingData;
    if (sold === 0) {
      status = inventoryNoSales;
    } else if (days !== null && untilDelivery !== null) {
      const sameDay = Math.abs(days - untilDelivery) <= Number.EPSILON * Math.max(1, untilDelivery) * 2;
      if (sameDay) {
        priority = 1;
        status = stock === 0 ? "brak zapasu w dniu dostawy" : "może zabraknąć w dniu dostawy";
      } else if (days < untilDelivery) {
        priority = 0;
        status = stock === 0 ? "brak zapasu przed dostawą" : "może zabraknąć przed dostawą";
      } else {
        status = "zapas powinien wystarczyć do dostawy";
      }
    }

    return { priority, hasData: stock !== null || sold !== null || deliveryDate !== null,
      row: { product, stock, days, delivery, shortage, status } };
  });

  if (!rows.some(({ hasData }) => hasData)) {
    throw new InventoryInputError("Uzupełnij zapas, sprzedaż lub termin dostawy przynajmniej jednego wpisanego produktu.");
  }

  rows.sort((a, b) => a.priority - b.priority ||
    (a.priority === 0 ? (a.row.days ?? 0) - (b.row.days ?? 0) : 0));
  return { status: "inventory", checkedOn, control: mission.control, rows: rows.map(({ row }) => row) };
}
