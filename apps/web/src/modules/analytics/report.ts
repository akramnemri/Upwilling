import { EVENT_RETENTION_MONTHS, eventDay } from "./definitions";

/**
 * Rules of the audience report (ADR-028, Task 5.8b), as pure functions run on the server only: an exact number never
 * leaves it. A small count could point to a person, so nothing on the page may let anyone work one out.
 *
 * Kept free of Payload and Next.js imports.
 */

/** Below this a number is not shown, only that it is small. */
export const SMALLEST_SHOWN = 10;
/** Lines shown per table: a stranger can make the site count many different domains. */
export const MAX_LINES = 100;

/** What was counted under one name in a month, as stored. */
export type Counted = { name: string; views: number };
/** The same as shown: rounded, or null for « moins de 10 ». */
export type ReportLine = { name: string; views: number | null };
export type ReportTable = {
  lines: ReportLine[];
  /** Sum of the rounded numbers shown. Never the real total, from which the small lines could be subtracted. */
  total: number;
  /** Lines left out because there are too many. */
  hidden: number;
};

export const roundViews = (views: number): number | null =>
  views < SMALLEST_SHOWN ? null : Math.round(views / 10) * 10;

/** Largest first. Equal lines are in alphabetical order, so their place does not tell which one was larger. */
export function toReportTable(counted: readonly Counted[]): ReportTable {
  const all = counted
    .map(({ name, views }) => ({ name, views: roundViews(views) }))
    .sort((a, b) => (b.views ?? 0) - (a.views ?? 0) || a.name.localeCompare(b.name, "fr"));
  const lines = all.slice(0, MAX_LINES);
  return {
    lines,
    total: lines.reduce((sum, { views }) => sum + (views ?? 0), 0),
    hidden: all.length - lines.length,
  };
}

/** The months to choose from (`2027-06`), this one first. The month being deleted is left out: it is incomplete. */
export function reportMonths(now: Date): string[] {
  const today = eventDay(now);
  return Array.from({ length: EVENT_RETENTION_MONTHS }, (_, back) =>
    new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1))
      .toISOString()
      .slice(0, 7),
  );
}

const MONTH = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});

/** `2027-06` as « juin 2027 ». */
export const formatMonth = (month: string): string =>
  MONTH.format(new Date(`${month}-01T12:00:00Z`));
