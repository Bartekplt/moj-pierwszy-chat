import { z } from "zod";

export const complaintEventType = "nowa_reklamacja";
const identifier = z.string().max(128).regex(/^[A-Za-z0-9#][A-Za-z0-9._:/#-]*$/);
const description = z.string().trim().min(1).max(4000);
const customer = z.string().trim().max(200).optional();

// z.object pomija dodatkowe pola z integracji. Dane klienta służą tylko do maskowania tekstu.
export const webhookEvent = z.discriminatedUnion("type", [
  z.object({
    event_id: identifier,
    type: z.literal(complaintEventType),
    data: z.object({
      klient: customer,
      numer_zamowienia: identifier,
      opis: description,
      oczekiwane_rozwiazanie: description.max(1000),
    }),
  }),
  z.object({
    event_id: identifier,
    type: z.literal("nowa_opinia"),
    data: z.object({
      klient: customer,
      numer_zamowienia: identifier.optional(),
      ocena: z.number().int().min(1).max(5),
      tresc: description,
    }),
  }),
]);

export type WebhookEvent = z.infer<typeof webhookEvent>;
