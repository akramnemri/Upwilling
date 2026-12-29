import type { CollectionConfig, Field, Payload, Where } from "payload";

import { isSuperAdmin, nobody } from "../access";
import { RETENTION_DAYS } from "../retention";

/**
 * Payload's jobs collection (`payload-jobs`, ADR-007), shown read-only to super admins (Task 3.5a), so a failed
 * email is visible in the admin instead of only in the worker's log. Everything else stays as Payload builds it.
 *
 * `input` and `log` are never shown and never returned to a request: an email job's input holds the recipient's
 * address and the link it sends, which carries a live verification or reset token. Payload's runner reads and
 * writes jobs through the database adapter, so these read rules do not affect the worker.
 */
const HIDDEN_FIELDS = new Set(["input", "log"]);

/** French labels for the columns and fields the admin shows (UI copy is French). */
const LABELS: Record<string, string> = {
  taskSlug: "Tâche",
  totalTried: "Essais",
  hasError: "En erreur",
  error: "Erreur",
  completedAt: "Terminée le",
  queue: "File",
  waitUntil: "Prochain essai",
  processing: "En cours",
};

/** Hides `input` and `log` wherever Payload puts them (`log` sits in an unnamed tab). */
function hideSensitive(field: Field): Field {
  if (field.type === "tabs") {
    return {
      ...field,
      tabs: field.tabs.map((tab) => ({ ...tab, fields: tab.fields.map(hideSensitive) })),
    };
  }
  if ((field.type === "row" || field.type === "collapsible") && !("name" in field)) {
    return { ...field, fields: field.fields.map(hideSensitive) };
  }
  if (!("name" in field)) {
    return field;
  }
  const name = String(field.name);
  if (!HIDDEN_FIELDS.has(name)) {
    const label = LABELS[name];
    return label === undefined ? field : ({ ...field, label } as Field);
  }
  // Payload computes the virtual `taskStatus` from `log` after these rules, so it comes out empty too.
  return {
    ...field,
    access: { read: () => false, create: () => false, update: () => false },
    admin: { ...field.admin, disabled: true },
  } as Field;
}

export function jobsCollectionOverrides({
  defaultJobsCollection,
}: {
  defaultJobsCollection: CollectionConfig;
}): CollectionConfig {
  return {
    ...defaultJobsCollection,
    labels: { singular: "Tâche de fond", plural: "Tâches de fond" },
    access: {
      // Read-only, super admins only (plan D1). Cancelling stays on jobs.access.cancel.
      read: ({ req }) => isSuperAdmin(req.user),
      create: nobody,
      update: nobody,
      delete: nobody,
    },
    admin: {
      ...defaultJobsCollection.admin,
      group: "Système",
      hidden: ({ user }) => !isSuperAdmin(user),
      description:
        "Lecture seule. Les e-mails partent par ces tâches : une tâche en erreur après tous ses essais n’a pas été envoyée.",
      defaultColumns: ["taskSlug", "createdAt", "totalTried", "hasError", "completedAt"],
      useAsTitle: "taskSlug",
    },
    fields: defaultJobsCollection.fields.map(hideSensitive),
  };
}

const DAY = 24 * 60 * 60 * 1000;
/**
 * Plan D3: failed jobs are kept 90 days (time to look into them). Completed jobs need no rule: Payload deletes
 * them as soon as they finish (`deleteJobOnComplete`, true by default).
 */
export const FAILED_JOB_RETENTION_DAYS = RETENTION_DAYS.failedJobs;

/**
 * Deletes failed jobs past their retention (worker, daily). Waiting and running jobs are never touched.
 * System operation: no user is acting, and nothing from a request reaches the query.
 */
export async function deleteOldJobs(payload: Payload, now: Date = new Date()): Promise<number> {
  const before = new Date(now.getTime() - FAILED_JOB_RETENTION_DAYS * DAY).toISOString();
  const where: Where = {
    and: [{ hasError: { equals: true } }, { updatedAt: { less_than: before } }],
  };
  const result = await payload.delete({ collection: "payload-jobs", where, overrideAccess: true });
  return result.docs.length;
}
