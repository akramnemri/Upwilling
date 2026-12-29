import type { Access, CollectionConfig } from "payload";

import { isSuperAdmin, nobody, siteIdsWithRole, siteRole } from "../../core";
import {
  ANALYTICS_EVENT_NAMES,
  ANALYTICS_EVENTS,
  EVENT_RETENTION_MONTHS,
  SCREEN_ONLY_EVENTS,
} from "../definitions";

type MaybeUser = Parameters<typeof isSuperAdmin>[0];

/** The site's managers, without the events that only a screen may add up; super admins included (ADR-043). */
const readListedEvents: Access = async (args) => {
  const own = await siteRole("manager")(args);
  const listed = { eventName: { not_in: SCREEN_ONLY_EVENTS } };
  if (own === false) {
    return false;
  }
  return own === true ? listed : { and: [own, listed] };
};

/**
 * Business events counted by our server (ADR-028, Task 5.8a), tenant-scoped by the multi-tenant plugin. Append-only:
 * the application writes as the system (services/record-event.ts), the worker deletes after the retention, and no
 * request may do either. No personal data and no identifier, not even hashed; still read by the site's managers only,
 * because a very small count can point to someone.
 */
export const AnalyticsEvents: CollectionConfig = {
  slug: "analytics-events",
  labels: { singular: "Événement mesuré", plural: "Événements mesurés" },
  disableDuplicate: true,
  // Payload's own creation date would keep the exact time, which `occurredAt` avoids on purpose.
  timestamps: false,
  admin: {
    hidden: ({ user }) => {
      const current = user as unknown as MaybeUser;
      return !isSuperAdmin(current) && siteIdsWithRole(current, "manager").length === 0;
    },
    useAsTitle: "eventName",
    defaultColumns: ["eventName", "occurredAt"],
    description:
      "Messages, candidatures, adhésions, dons et étapes des commandes d’entreprises comptés par le site quand l’interrupteur « Mesure d’audience » est activé. " +
      "Aucune donnée personnelle. Le suivi des cours en ligne se lit seulement dans « Suivi des cours ». " +
      `Chaque ligne est supprimée automatiquement après ${EVENT_RETENTION_MONTHS} mois.`,
  },
  defaultSort: "-occurredAt",
  access: {
    read: readListedEvents,
    create: nobody,
    update: nobody,
    delete: nobody,
  },
  fields: [
    {
      name: "eventName",
      label: "Événement",
      type: "select",
      required: true,
      options: ANALYTICS_EVENT_NAMES.map((value) => ({
        value,
        label: ANALYTICS_EVENTS[value].label,
      })),
    },
    {
      name: "occurredAt",
      label: "Jour",
      type: "date",
      required: true,
      index: true,
      admin: { date: { pickerAppearance: "dayOnly", displayFormat: "d MMMM yyyy" } },
    },
    {
      // JSON: each event has its own short list of properties (definitions.ts).
      name: "properties",
      label: "Précisions",
      type: "json",
    },
  ],
};
