import { withFirstOfMonth } from "../../../lib/french-date";

/** Session dates are stored in UTC and always shown in French, on Paris time, wherever the server or visitor is. */
export const SESSION_TIME_ZONE = "Europe/Paris";

const longDay = new Intl.DateTimeFormat("fr-FR", {
  timeZone: SESSION_TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const clock = new Intl.DateTimeFormat("fr-FR", {
  timeZone: SESSION_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
});

const day = (date: Date): string => withFirstOfMonth(longDay.format(date));

function time(date: Date): string {
  // « 09:00 » reads « 9 h » and « 17:30 » reads « 17 h 30 » in French text.
  const [hour = "", minute = ""] = clock.format(date).split(":");
  return minute === "00" ? `${Number(hour)} h` : `${Number(hour)} h ${minute}`;
}

/** « mardi 12 janvier 2027 à 9 h » */
export function formatMoment(date: Date): string {
  return `${day(date)} à ${time(date)}`;
}

/** « le mardi 12 janvier 2027, de 9 h à 17 h » or « du mardi … à 9 h au mercredi … à 17 h » */
export function formatSessionDates(startsAt: Date, endsAt: Date): string {
  return day(startsAt) === day(endsAt)
    ? `le ${day(startsAt)}, de ${time(startsAt)} à ${time(endsAt)}`
    : `du ${formatMoment(startsAt)} au ${formatMoment(endsAt)}`;
}
