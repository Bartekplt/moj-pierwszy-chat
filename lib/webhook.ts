import { z } from "zod";

const eventText = z.string().refine((value) => value.trim().length > 0);

export const webhookEvent = z.object({
  event_id: eventText,
  type: eventText,
  data: z.record(z.string(), z.json()),
}).catchall(z.json());

export type WebhookEvent = z.infer<typeof webhookEvent>;

export const complaintEventType = "nowa_reklamacja";

export const complaintData = z.object({
  numer_zamowienia: eventText,
  opis: eventText,
  oczekiwane_rozwiazanie: eventText,
});
