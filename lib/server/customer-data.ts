import { containsPesel } from "./pesel.ts";

// Dane kontaktowe nie są potrzebne do ustalenia tematu i pilności sprawy.
const email = /(?<![\p{L}\p{N}._%+'-])[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const phone = /(?<![\p{L}\d])(?:(?:\+|00)?48[ \t.-]?)?(?:\(\d{2}\)[ \t.-]?\d|\d(?:[ \t.-]?\d){2})(?:[ \t.-]?\d){6}(?![\p{L}\d])/gu;

export function maskCustomerContacts(text: string): string {
  const body = text.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(email, "[e-mail]");
  return body.replace(phone, (value, offset: number) => {
    // Dziewięciocyfrowy identyfikator zamówienia też może wyglądać jak telefon.
    const prefix = body.slice(Math.max(0, offset - 40), offset);
    if (/^\d{9}$/u.test(value) && /(?:zamówieni[aeu]|faktur[ay]|przesyłk[ai])\s*(?:nr\.?|numer)?\s*[:#-]?\s*$/iu.test(prefix)) return value;
    return "[telefon]";
  });
}

// Regulaminy zawierają publiczne dane firm. Zatrzymuj kontakt opisany jako
// należący do klienta lub pochodzący z nagłówka prywatnej korespondencji.
const addressHeader = /^(?:od|from|nadawca|do|to|odbiorca|dw|cc|udw|bcc|reply-to|return-path)\s*:/iu;
const customerLabel = /(?:^|(?:kontakt(?: do)?|dane|adres|e-?mail|tel\.?|telefon)\s+)(?:klient(?:ka|a|ki)?|kupując(?:y|ego|a|ej)|zamawiając(?:y|ego|a|ej)|odbiorc[ay])\s*[:=–-]/iu;

export function isAddressHeader(line: string) {
  return addressHeader.test(line.trim());
}

export function customerMessageForModel(message: string) {
  const body = message.normalize("NFKC").replace(/\p{Cf}/gu, "").split(/\r?\n/u)
    .filter(line => !isAddressHeader(line) && !/^(?:data|date)\s*:/iu.test(line.trim()))
    .join("\n").trim();
  return maskCustomerContacts(body)
    .replace(/(zamówieni[aeu]\s*(?:nr\.?|numer)?\s*[:#-]?\s*)(?=[\w#./-]*\d)[\w#./-]+/giu, "$1[numer zamówienia]");
}

export function hasPrivateDocumentData(text: string): boolean {
  if (containsPesel(text)) return true;
  const lines = text.normalize("NFKC").replace(/\p{Cf}/gu, "").split(/\r?\n/u);
  return lines.some((line, index) => {
    if (!isAddressHeader(line) && !customerLabel.test(line.trim())) return false;
    const value = line + (line.trimEnd().endsWith(":") ? "\n" + (lines[index + 1] ?? "") : "");
    return maskCustomerContacts(value) !== value;
  });
}
