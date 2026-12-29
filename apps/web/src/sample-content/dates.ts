/** Dates of the sample content, worked out from the day the command runs. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** Public holidays with a fixed date, `month-day`. The moving ones are left out: this is sample content. */
const HOLIDAYS = new Set(["1-1", "5-1", "5-8", "7-14", "8-15", "11-1", "11-11", "12-25"]);

const isHoliday = (day: Date): boolean =>
  HOLIDAYS.has(`${day.getUTCMonth() + 1}-${day.getUTCDate()}`);

const addDays = (day: Date, count: number): Date => new Date(day.getTime() + count * DAY_MS);

/** `hour` o'clock in Paris on the calendar day of `day` (read in UTC). */
function parisHour(day: Date, hour: number): Date {
  const guess = new Date(day);
  guess.setUTCHours(hour, 0, 0, 0);
  const shown = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Paris",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(guess),
  );
  return new Date(guess.getTime() - (shown - hour) * 60 * 60 * 1000);
}

/**
 * A session of `days` days, from 9:00 to 17:00 in Paris: starts on the first Monday at least `weeks` weeks after
 * `today`, or a later one when that week has a public holiday.
 */
export function sessionDates(
  today: Date,
  weeks: number,
  days: number,
): { startsAt: string; endsAt: string } {
  let monday = addDays(today, weeks * 7);
  monday = addDays(monday, (8 - monday.getUTCDay()) % 7);
  while (Array.from({ length: days }, (_, index) => addDays(monday, index)).some(isHoliday)) {
    monday = addDays(monday, 7);
  }
  return {
    startsAt: parisHour(monday, 9).toISOString(),
    endsAt: parisHour(addDays(monday, days - 1), 17).toISOString(),
  };
}

/** The date shown on an article, `days` days before `today`. */
export function daysAgo(today: Date, days: number): string {
  const day = addDays(today, -days);
  day.setUTCHours(12, 0, 0, 0);
  return day.toISOString();
}
