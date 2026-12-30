export const inventoryUsageEndpoint = "missions-inventory";
export const noModelPrefix = "no-model:";

// Tylko jawne oznaczenie potwierdza brak wywołania. Dawne zera pozostają niejednoznaczne.
export function measuredTokens(row: { endpoint?: string; input_tokens?: number; output_tokens?: number }) {
  const noModel = row.endpoint === inventoryUsageEndpoint || row.endpoint?.startsWith(noModelPrefix);
  if (noModel && row.input_tokens === 0 && row.output_tokens === 0) return 0;
  const total = (row.input_tokens ?? 0) + (row.output_tokens ?? 0);
  return total > 0 ? total : null;
}

// Ta sama reguła dla dnia, całego okresu i panelu administratora.
export function tokenSummary(measured: number, hasGap: boolean) {
  return {
    tokens: hasGap && measured === 0 ? null : measured,
    tokensPartial: hasGap && measured > 0,
  };
}
