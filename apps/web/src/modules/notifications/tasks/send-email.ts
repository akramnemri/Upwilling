import type { Payload, PayloadRequest, TaskConfig } from "payload";

import { TENANT_SLUGS, type TenantSlug } from "../../core";
import {
  contentFor,
  EMAIL_TEMPLATES,
  renderContent,
  type EmailContent,
  type EmailTemplate,
} from "../templates";

export const SEND_EMAIL_TASK = "sendEmail";

/** What a caller puts in the queue: who, which message, for which site, and the link if the message has one. */
export type SendEmailInput = {
  to: string;
  template: EmailTemplate;
  site: TenantSlug;
  url?: string | undefined;
  /** Number of the message in the admin (the `…Received` templates). */
  reference?: string | undefined;
};

// Used when a site has no settings document yet (a fresh database before the seed or the admin fills it).
const FALLBACK_SITE_NAMES: Record<TenantSlug, string> = {
  upwilling: "UpWilling",
  careerboost: "Career Boost",
};

/**
 * The site's name as visitors know it, from its settings. The job runs as the system, not for a request:
 * overrideAccess is needed to read across sites, and nothing from the job input reaches a query except the
 * site slug, which the input schema limits to the known sites.
 */
async function siteNameFor(
  payload: Payload,
  site: TenantSlug,
  req: PayloadRequest | undefined,
): Promise<string> {
  const settings = await payload.find({
    collection: "site-settings",
    where: { "tenant.slug": { equals: site } },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    ...(req === undefined ? {} : { req }),
  });
  return settings.docs[0]?.siteName ?? FALLBACK_SITE_NAMES[site];
}

export type EmailAttachment = { filename: string; content: Buffer; contentType: string };

/** For job handlers only (ADR-012): sends now, under the site's own name. Requests queue a job instead. */
export async function sendSiteEmail(
  payload: Payload,
  {
    site,
    to,
    content,
    attachments = [],
    req,
  }: {
    site: TenantSlug;
    to: string;
    content: (siteName: string) => EmailContent;
    attachments?: EmailAttachment[];
    /** From inside a transaction: without it, enough emails at once would each wait for another's connection, forever. */
    req?: PayloadRequest;
  },
): Promise<void> {
  const siteName = await siteNameFor(payload, site, req);
  const email = renderContent(content(siteName), siteName);
  await payload.sendEmail({
    // Each site sends under its own name (01_ARCHITECTURE.md §6), from the one configured address.
    from: { name: siteName, address: payload.email.defaultFromAddress },
    to,
    subject: email.subject,
    html: email.html,
    text: email.text,
    ...(attachments.length === 0 ? {} : { attachments }),
  });
}

/**
 * Sends one transactional email (ADR-012, Task 3.4a). Runs in the worker only; requests queue it with
 * `queueEmail`. Retried with an exponential delay (30 s, 1 min, 2 min, 4 min, 8 min), which rides out a short
 * SMTP outage; after the last attempt the job stays in the queue with its error (visible in the admin with
 * Task 3.5). A message is rendered at send time, so a fixed template applies to emails still waiting.
 */
export const sendEmailTask: TaskConfig<"sendEmail"> = {
  slug: SEND_EMAIL_TASK,
  label: "Envoyer un e-mail",
  retries: { attempts: 5, backoff: { type: "exponential", delay: 30_000 } },
  inputSchema: [
    { name: "to", type: "email", required: true },
    {
      name: "template",
      type: "select",
      required: true,
      options: EMAIL_TEMPLATES.map((value) => ({ value, label: value })),
    },
    {
      name: "site",
      type: "select",
      required: true,
      options: TENANT_SLUGS.map((value) => ({ value, label: value })),
    },
    { name: "url", type: "text" },
    { name: "reference", type: "text" },
  ],
  outputSchema: [{ name: "sentAt", type: "date", required: true }],
  handler: async ({ input, req }) => {
    await sendSiteEmail(req.payload, {
      site: input.site,
      to: input.to,
      content: (siteName) =>
        contentFor(input.template, {
          siteName,
          url: input.url ?? undefined,
          reference: input.reference ?? undefined,
        }),
    });
    return { output: { sentAt: new Date().toISOString() } };
  },
};

/**
 * Puts an email in the queue; the worker sends it within seconds, or later if SMTP or the worker is down.
 * Never sends inline (ADR-012): a slow or failing mail server must not slow down or fail a request.
 */
export async function queueEmail(
  payload: Payload,
  input: SendEmailInput,
  options: { req?: PayloadRequest } = {},
): Promise<void> {
  await payload.jobs.queue({
    task: SEND_EMAIL_TASK,
    input: { ...input, url: input.url ?? null, reference: input.reference ?? null },
    // Inside the caller's transaction when given: the email is queued only if the rest is saved too.
    ...(options.req === undefined ? {} : { req: options.req }),
  });
}
