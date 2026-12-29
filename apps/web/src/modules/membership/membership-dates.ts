import { withFirstOfMonth } from "../../lib/french-date";

/**
 * Membership periods are whole days in France: a membership ends at midnight, Paris time, whatever the server's time
 * zone. Dates are stored in UTC.
 */
const TIME_ZONE = "Europe/Paris";

const dayParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const parisHour = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  hourCycle: "h23",
});
const frenchDay = new Intl.DateTimeFormat("fr-FR", { timeZone: TIME_ZONE, dateStyle: "long" });

/**
 * The end of a period of `months` months: midnight at the start of the same day of the month, `months` later. The day
 * before is the last one included. Where that day does not exist (29 February), the 1st of the next month: a
 * membership is never shorter than promised.
 */
export function periodEnd(startsAt: Date, months: number): Date {
  const [year = 0, month = 0, day = 0] = dayParts.format(startsAt).split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, day));
  if (target.getUTCDate() !== day) {
    target.setUTCDate(1);
  }
  // Midnight UTC is 1 or 2 o'clock in Paris that day: that hour is the difference. The clocks change at 1:00 UTC, so
  // it is also the difference at midnight in Paris.
  return new Date(target.getTime() - Number(parisHour.format(target)) * 60 * 60 * 1000);
}

/** « 28 décembre 2026 » */
export function formatDay(date: Date): string {
  return withFirstOfMonth(frenchDay.format(date));
}

/** The last day included in a period that ends at `endsAt`. */
export function formatLastDay(endsAt: Date): string {
  return withFirstOfMonth(frenchDay.format(new Date(endsAt.getTime() - 1)));
}
