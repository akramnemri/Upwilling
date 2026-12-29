/**
 * Business events counted by our own server (ADR-028, Task 5.8a). The list, the naming rule and what must never be
 * recorded are in docs/analytics/events.md: a new event needs its line there, in the same PR.
 *
 * Kept free of Payload and Next.js imports.
 */

import { RETENTION_MONTHS } from "../core/retention";

type AllowedValue = string | boolean | number;
/** What a property may hold: one of a few values, or a whole number from 1 to a limit. */
type PropertyRule = readonly AllowedValue[] | { readonly integerUpTo: number };
type PropertyRules = Readonly<Record<string, PropertyRule>>;

/** A training or a session: public pages of the catalogue, never a person or an order. */
const CATALOG_ID = { integerUpTo: 2_147_483_647 } as const;
/** What every step of a company's order says (Task 7.5, ADR-040). */
const ORDER = {
  training: CATALOG_ID,
  session: CATALOG_ID,
  seats: { integerUpTo: 1000 },
  /** Missing in the events older than the transfers (Task 7.3): those orders were paid by card. */
  payment: ["card", "transfer"],
} as const;
/**
 * An unpaid order only says whether its price was reduced: « Tarif membre » says something about the buyer, and that order
 * forgets it after 30 days (ADR-036), long before its events go.
 */
const UNPAID_ORDER = { ...ORDER, reduced: [true, false] } as const;
const PAID_ORDER = { ...ORDER, reduction: ["none", "code", "member", "group"] } as const;

/** An online course (Task 9.1, ADR-043). Never the learner, their access or a lesson. */
const COURSE = { course: CATALOG_ID } as const;

/**
 * For each event, its French label in the admin and the only properties, with their only values, it may carry. `screenOnly`: a
 * single line could point to a person, so no list and no API shows it, only a screen that hides small numbers.
 */
export const ANALYTICS_EVENTS = {
  volunteer_application_received: { label: "Candidature bénévole reçue", properties: {} },
  contact_message_received: { label: "Message de contact reçu", properties: {} },
  membership_checkout_started: { label: "Adhésion commencée", properties: {} },
  membership_activated: { label: "Adhésion payée", properties: {} },
  donation_checkout_started: { label: "Don commencé", properties: { kind: ["one_off"] } },
  donation_received: { label: "Don reçu", properties: { kind: ["one_off"] } },
  order_form_opened: {
    label: "Commande : formulaire ouvert",
    properties: { training: CATALOG_ID, session: CATALOG_ID },
  },
  order_placed: { label: "Commande passée", properties: UNPAID_ORDER },
  order_payment_opened: { label: "Commande : page de paiement ouverte", properties: UNPAID_ORDER },
  order_paid: { label: "Commande payée, places confirmées", properties: PAID_ORDER },
  order_cancelled: {
    label: "Commande annulée sans paiement",
    properties: { ...UNPAID_ORDER, reason: ["given_up", "expired", "session_cancelled"] },
  },
  order_to_refund: {
    label: "Commande à rembourser",
    properties: {
      ...PAID_ORDER,
      reason: ["seats_lost", "paid_after_cancellation", "session_cancelled"],
    },
  },
  course_access_opened: { label: "Cours : accès ouvert", properties: COURSE, screenOnly: true },
  course_started: { label: "Cours : commencé", properties: COURSE, screenOnly: true },
  course_progressed: {
    label: "Cours : étape atteinte",
    properties: { ...COURSE, percent: [25, 50, 75] },
    screenOnly: true,
  },
  course_completed: { label: "Cours : terminé", properties: COURSE, screenOnly: true },
  course_access_ended: {
    label: "Cours : accès fini",
    properties: { ...COURSE, outcome: ["finished", "unfinished", "withdrawn"] },
    screenOnly: true,
  },
} as const satisfies Record<
  string,
  { label: string; properties: PropertyRules; screenOnly?: true }
>;

export type AnalyticsEventName = keyof typeof ANALYTICS_EVENTS;

export const ANALYTICS_EVENT_NAMES = Object.keys(ANALYTICS_EVENTS) as AnalyticsEventName[];

export const SCREEN_ONLY_EVENTS = ANALYTICS_EVENT_NAMES.filter(
  (name) => "screenOnly" in ANALYTICS_EVENTS[name],
);

type PropertiesOf<Name extends AnalyticsEventName> = {
  -readonly [
    Key in keyof (typeof ANALYTICS_EVENTS)[Name]["properties"]
  ]: (typeof ANALYTICS_EVENTS)[Name]["properties"][Key] extends readonly (infer Value)[]
    ? Value
    : number;
};

/** The events without properties. */
type PlainEventName = {
  [Name in AnalyticsEventName]: keyof PropertiesOf<Name> extends never ? Name : never;
}[AnalyticsEventName];

/** One event to record. `properties` exists only for the events that have some. */
export type AnalyticsEvent =
  | { name: PlainEventName }
  | {
      [Name in Exclude<AnalyticsEventName, PlainEventName>]: {
        name: Name;
        properties: PropertiesOf<Name>;
      };
    }[Exclude<AnalyticsEventName, PlainEventName>];

/**
 * Second barrier behind the types: keeps a property only if it is listed with that very value, or is a number within its
 * limit, so personal data passed by mistake never reaches the table.
 */
export function keepAllowedProperties(
  allowed: PropertyRules,
  properties: Readonly<Record<string, unknown>>,
): Record<string, AllowedValue> {
  const kept: Record<string, AllowedValue> = {};
  for (const [name, rule] of Object.entries(allowed)) {
    const given = properties[name];
    const value =
      "integerUpTo" in rule
        ? wholeNumber(given, rule.integerUpTo)
        : rule.find((candidate) => candidate === given);
    if (value !== undefined) {
      kept[name] = value;
    }
  }
  return kept;
}

const wholeNumber = (value: unknown, limit: number): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= limit
    ? value
    : undefined;

export const EVENT_RETENTION_MONTHS = RETENTION_MONTHS.analytics;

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
