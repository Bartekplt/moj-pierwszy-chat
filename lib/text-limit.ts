const chatMessageLimit = 4000;
export const longMessage = `Skróć wiadomość do ${chatMessageLimit} znaków i spróbuj ponownie.`;

// Czat liczy znaki Unicode, więc np. emoji zajmuje jedno miejsce.
export function chatLengthError(text: string) {
  if (text.length <= chatMessageLimit || Array.from(text).length <= chatMessageLimit) return undefined;
  return longMessage;
}

// Sprawdzamy pełny tekst tak samo jak na serwerze. HTML maxLength potrafi
// obciąć wklejoną końcówkę, zanim formularz dostanie zdarzenie zmiany.
export function textLimitError(text: string, limit: number) {
  if (text.length <= limit) return undefined;
  const maximum = limit.toLocaleString("pl-PL", { useGrouping: true }).replaceAll("\u00a0", " ");
  return `Skróć tekst do ${maximum} znaków.`;
}

export function countedTextLimitError(text: string, limit: number) {
  const error = textLimitError(text, limit);
  return error && `${error} Wpisano ${text.length.toLocaleString("pl-PL")}.`;
}
