import type { Payload, Where } from "payload";

import type { FormSubmission } from "../../../payload-types";
import type { TenantSlug } from "../../core";
import { findTenantId } from "../../core/server";
import { normalizeEmail } from "../validation";

/**
 * Data subject requests (02_CODING_STANDARDS.md §8): what one site holds about one address, and erasing who wrote it.
 * Always for one site: each is a separate data controller. They run as the system; no screen calls them yet, so a
 * future caller must first check that its user manages that site.
 */

/** Everything the visitor gave, plus when and what became of it. Never the technical columns. */
export type ExportedSubmission = Pick<
  FormSubmission,
  | "id"
  | "kind"
  | "status"
  | "name"
  | "email"
  | "phone"
  | "subject"
  | "interests"
  | "availability"
  | "company"
  | "participants"
  | "requestStatus"
  | "message"
  | "createdAt"
> & {
  /** Title of the training a company asked for. */
  training: string | null;
};

async function messagesFrom(tenant: TenantSlug, email: string): Promise<Where> {
  return {
    and: [
      { tenant: { equals: await findTenantId(tenant) } },
      { email: { equals: normalizeEmail(email) } },
    ],
  };
}

export async function exportSubmissions(
  payload: Payload,
  { tenant, email }: { tenant: TenantSlug; email: string },
): Promise<ExportedSubmission[]> {
  const { docs } = await payload.find({
    collection: "form-submissions",
    where: await messagesFrom(tenant, email),
    sort: "createdAt",
    // The training's title, not its id, means something to the person.
    depth: 1,
    populate: { trainings: { title: true } },
    pagination: false,
    overrideAccess: true,
  });
  return docs.map((doc) => ({
    id: doc.id,
    kind: doc.kind,
    status: doc.status,
    name: doc.name ?? null,
    email: doc.email ?? null,
    phone: doc.phone ?? null,
    subject: doc.subject ?? null,
    interests: doc.interests ?? null,
    availability: doc.availability ?? null,
    company: doc.company ?? null,
    participants: doc.participants ?? null,
    training: typeof doc.training === "object" ? (doc.training?.title ?? null) : null,
    requestStatus: doc.requestStatus ?? null,
    message: doc.message ?? null,
    createdAt: doc.createdAt,
  }));
}

/**
 * Empties every field the person filled in freely, and the duplicate key computed from them. The kind, the dates, the
 * status and what was chosen or counted (interests, availability, training, participants) stay, for counting. Returns how many messages changed.
 */
export async function anonymizeSubmissions(
  payload: Payload,
  { tenant, email }: { tenant: TenantSlug; email: string },
  now: Date = new Date(),
): Promise<number> {
  const result = await payload.update({
    collection: "form-submissions",
    where: await messagesFrom(tenant, email),
    data: {
      name: null,
      email: null,
      phone: null,
      subject: null,
      company: null,
      message: null,
      dedupeKey: null,
      anonymizedAt: now.toISOString(),
    },
    depth: 0,
    overrideAccess: true,
  });
  if (result.errors.length > 0) {
    throw new Error(`${result.errors.length} form submissions could not be anonymised`);
  }
  return result.docs.length;
}
