/**
 * Business events counted by our own server (ADR-028, Task 5.8a). The list, the naming rule and what must never be
 * recorded are in docs/analytics/events.md: a new event needs its line there, in the same PR.
 *
 * Kept free of Payload and Next.js imports.
 */

type AllowedValue = string | boolean;

/** For each event, its French label in the admin and the only properties, with their only values, it may carry. */
export const ANALYTICS_EVENTS = {
  volunteer_application_received: { label: "Candidature bénévole reçue", properties: {} },
  contact_message_received: { label: "Message de contact reçu", properties: {} },
  membership_checkout_started: { label: "Adhésion commencée", properties: {} },
  membership_activated: { label: "Adhésion payée", properties: {} },
  donation_checkout_started: { label: "Don commencé", properties: { kind: ["one_off"] } },
  donation_received: { label: "Don reçu", properties: { kind: ["one_off"] } },
} as const satisfies Record<
  string,
  { label: string; properties: Readonly<Record<string, readonly AllowedValue[]>> }
>;

export type AnalyticsEventName = keyof typeof ANALYTICS_EVENTS;

export const ANALYTICS_EVENT_NAMES = Object.keys(ANALYTICS_EVENTS) as AnalyticsEventName[];

type PropertiesOf<Name extends AnalyticsEventName> = {
  -readonly [
    Key in keyof (typeof ANALYTICS_EVENTS)[Name]["properties"]
  ]: (typeof ANALYTICS_EVENTS)[Name]["properties"][Key] extends readonly (infer Value)[]
    ? Value
    : never;
};

/** One event to record. `properties` exists only for the events that have some. */
export type AnalyticsEvent = {
  [Name in AnalyticsEventName]: keyof PropertiesOf<Name> extends never
    ? { name: Name }
    : { name: Name; properties: PropertiesOf<Name> };
}[AnalyticsEventName];

/**
 * Second barrier behind the types: keeps a property only if it is listed with that very value, so personal data passed
 * by mistake never reaches the table.
 */
export function keepAllowedProperties(
  allowed: Readonly<Record<string, readonly AllowedValue[]>>,
  properties: Readonly<Record<string, unknown>>,
): Record<string, AllowedValue> {
  const kept: Record<string, AllowedValue> = {};
  for (const [name, values] of Object.entries(allowed)) {
    const value = values.find((candidate) => candidate === properties[name]);
    if (value !== undefined) {
      kept[name] = value;
    }
  }
  return kept;
}

/** Provisional (PO to confirm): enough to compare a month with the same month a year earlier. */
export const EVENT_RETENTION_MONTHS = 13;

const PARIS_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * The day in Paris, as Payload stores a day without a time: noon UTC. The real time is never stored: on a quiet day it
 * could be matched to one person's message or donation.
 */
export function eventDay(now: Date): Date {
  return new Date(`${PARIS_DAY.format(now)}T12:00:00.000Z`);
}

/** Events of a day before this one are past their retention. */
export function eventRetentionLimit(now: Date): Date {
  const limit = eventDay(now);
  const dayOfMonth = limit.getUTCDate();
  limit.setUTCMonth(limit.getUTCMonth() - EVENT_RETENTION_MONTHS);
  if (limit.getUTCDate() !== dayOfMonth) {
    // 31 March minus 13 months is not 3 March: back to the last day of February.
    limit.setUTCDate(0);
  }
  return limit;
}
