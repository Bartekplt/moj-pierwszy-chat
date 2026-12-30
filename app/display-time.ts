import { briefingTimeZone } from "../lib/briefing.ts";

const polishTime = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "long", timeStyle: "short", timeZone: briefingTimeZone,
});

export function displayTime(timestamp: string) {
  return polishTime.format(new Date(timestamp));
}
