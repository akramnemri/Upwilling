"use server";

import { notFound } from "next/navigation";

import { getEnv } from "../../../lib/env";
import { GENERIC_ERROR_MESSAGE } from "../../../lib/errors";
import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
import { findPublishedTrainingId } from "../../catalog/server";
import { FEATURE_COPY, type TenantSlug } from "../../core";
import {
  currentSiteFeatures,
  overLimit,
  RATE_LIMITED_MESSAGE,
  RATE_LIMITS,
  requireSite,
  siteUrl,
  turnstileProblem,
} from "../../core/server";
import { type FormKind, siteOffersForm } from "../definitions";
import { storeSubmission } from "../services/submissions";
import {
  contactSchema,
  type FieldErrors,
  inCompanyRequestSchema,
  parseSubmission,
  type Submission,
  volunteerSchema,
} from "../validation";

/**
 * Server actions of the public forms (Tasks 5.4, 6.3). Thin: they read the form, find the site from the Host header (never
 * from the form), run the shared checks and hand a validated message to the service. Next.js refuses an action whose
 * Origin does not match the host (CSRF).
 */

/** What the visitor typed, given back when the form is refused so nothing has to be typed again. */
export type FormValues = {
  name: string;
  email: string;
  phone: string;
  subject: string;
  interests: string[];
  availability: string;
  company: string;
  participants: string;
  /** Address of the chosen training, empty for none. */
  training: string;
  message: string;
};

export type FormState =
  | { status: "idle" }
  | { status: "sent" }
  /** `errors` name the fields to correct; `message` is for a refusal no field explains. */
  | { status: "error"; errors: FieldErrors; message?: string; values: FormValues };

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function readValues(formData: FormData): FormValues {
  return {
    name: text(formData, "name"),
    email: text(formData, "email"),
    phone: text(formData, "phone"),
    subject: text(formData, "subject"),
    interests: formData.getAll("interests").filter((value) => typeof value === "string"),
    availability: text(formData, "availability"),
    company: text(formData, "company"),
    participants: text(formData, "participants"),
    training: text(formData, "training"),
    message: text(formData, "message"),
  };
}

export async function sendContactAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = readValues(formData);
  const parsed = parseSubmission(contactSchema, { ...values, kind: "contact" });
  return parsed.ok
    ? receive("contact", parsed.data, formData, values)
    : { status: "error", errors: parsed.errors, values };
}

export async function sendVolunteerAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = readValues(formData);
  const parsed = parseSubmission(volunteerSchema, { ...values, kind: "volunteer" });
  return parsed.ok
    ? receive("volunteer", parsed.data, formData, values)
    : { status: "error", errors: parsed.errors, values };
}

/** A company asks for a training at its own premises or for its own staff (Task 6.3, AC-07). */
export async function sendInCompanyRequestAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = readValues(formData);
  const parsed = parseSubmission(inCompanyRequestSchema, { ...values, kind: "inCompanyRequest" });
  if (!parsed.ok) {
    return { status: "error", errors: parsed.errors, values };
  }
  const tenant = await requireSiteOffering("inCompanyRequest");
  let training: number | null = null;
  if (values.training !== "") {
    try {
      training = await findPublishedTrainingId(tenant, values.training);
    } catch (error) {
      logFailure(tenant, "inCompanyRequest", error);
      return { status: "error", errors: {}, message: GENERIC_ERROR_MESSAGE, values };
    }
    if (training === null) {
      return { status: "error", errors: { training: UNKNOWN_TRAINING }, values };
    }
  }
  return receive("inCompanyRequest", { ...parsed.data, training }, formData, values);
}

// Also what a visitor reads when the training was withdrawn while the form was open.
const UNKNOWN_TRAINING = "Cette formation n’est plus proposée. Choisissez-en une autre.";

const RULES = {
  contact: RATE_LIMITS.contactForm,
  volunteer: RATE_LIMITS.volunteerForm,
  inCompanyRequest: RATE_LIMITS.inCompanyRequestForm,
} as const;

async function requireSiteOffering(kind: FormKind): Promise<TenantSlug> {
  const tenant = await requireSite();
  if (!siteOffersForm(tenant, kind)) {
    notFound();
  }
  return tenant;
}

async function receive(
  kind: FormKind,
  submission: Submission,
  formData: FormData,
  values: FormValues,
): Promise<FormState> {
  const tenant = await requireSiteOffering(kind);
  const refused = (message: string): FormState => ({
    status: "error",
    errors: {},
    message,
    values,
  });
  try {
    if (await overLimit(RULES[kind])) {
      return refused(RATE_LIMITED_MESSAGE);
    }
    // Kill switch, read from the database: off means off at once, even if the page was cached.
    if (!(await currentSiteFeatures(tenant)).forms) {
      return refused(FEATURE_COPY.forms.offMessage);
    }
    const problem = await turnstileProblem(formData, {
      form: kind,
      siteAddress: siteUrl(tenant, getEnv()),
    });
    if (problem !== null) {
      return refused(problem);
    }
    const result = await storeSubmission(await getPayloadClient(), tenant, submission);
    logOutcome(tenant, kind, result);
    // A duplicate reads like a success: the message did arrive.
    return { status: "sent" };
  } catch (error) {
    logFailure(tenant, kind, error);
    return refused(GENERIC_ERROR_MESSAGE);
  }
}

function logOutcome(
  tenant: TenantSlug,
  kind: FormKind,
  result: Awaited<ReturnType<typeof storeSubmission>>,
): void {
  const fields = { operation: "forms.receive", tenant, kind, outcome: result.outcome };
  if (result.outcome === "stored" && !result.notified) {
    getLogger().warn(
      { ...fields, submissionId: result.id },
      "form received but nobody notified: the site has no contact address",
    );
    return;
  }
  getLogger().info(fields, "form received");
}

/**
 * Logs what kind of failure it was, not its message: a failed SQL insert quotes its parameters, which here are the
 * visitor's name and message.
 */
function logFailure(tenant: TenantSlug, kind: FormKind, error: unknown): void {
  const errors: { name: string; code?: string }[] = [];
  for (let e = error; e instanceof Error && errors.length < 4; e = e.cause) {
    const code: unknown = "code" in e ? e.code : undefined;
    errors.push({ name: e.name, ...(typeof code === "string" ? { code } : {}) });
  }
  getLogger().error({ operation: "forms.receive", tenant, kind, errors }, "form not received");
}
