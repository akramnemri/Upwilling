import { getLogger } from "../../../lib/logger";
import { getPayloadClient } from "../../../lib/payload-client";
import type { TenantSlug } from "../../core";
import { currentSiteFeatures, findTenantId } from "../../core/server";
import {
  cleanPath,
  countedPath,
  isObviousBot,
  MAX_PAGE_VIEW_BYTES,
  referrerDomain,
} from "../page-views";
import { createMinuteCap } from "./minute-cap";
import { countPageView, countReferrer } from "./page-counters";

/** Page views counted per site and minute, all visitors together: far above a busy day, far below a flood. */
export const MAX_VIEWS_PER_MINUTE = 300;

const underCap = createMinuteCap(MAX_VIEWS_PER_MINUTE);

/** The site a request is for, always from its host, and that site's own address. */
export type CountedSite = { tenant: TenantSlug; origin: string };

/**
 * Receives one page view from a browser (Task 5.8b). Always the same empty answer, counted or not: a page never depends
 * on it, and a stranger learns nothing from it.
 *
 * Anyone can call this address, so the figures are indicative; what a caller can do is bounded: only pages that exist,
 * a daily limit of domains and a number of views per minute. The IP address, the user agent and the cookies are neither
 * stored nor logged.
 */
export async function receivePageView(
  request: Request,
  site: CountedSite | null,
  /** The addresses a visitor can open on this site. */
  listPaths: (tenant: TenantSlug) => Promise<ReadonlySet<string>>,
  now: Date = new Date(),
): Promise<Response> {
  if (site !== null) {
    try {
      await count(request, site, listPaths, now);
    } catch (error) {
      logFailure(site.tenant, error);
    }
  }
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

async function count(
  request: Request,
  { tenant, origin }: CountedSite,
  listPaths: (tenant: TenantSlug) => Promise<ReadonlySet<string>>,
  now: Date,
): Promise<void> {
  // Browsers always send Origin with a POST: without it, or with another one, this is not a page of the site.
  if (request.headers.get("origin") !== origin || isObviousBot(request.headers.get("user-agent"))) {
    return;
  }
  const view = parseBody(await readSmallBody(request));
  const path = cleanPath(view?.path);
  if (path === null || !(await listPaths(tenant)).has(path) || !underCap(tenant, now)) {
    return;
  }
  // From the database, not the cache: off means off at once, also for pages already open. Unreadable means off.
  if (!(await currentSiteFeatures(tenant)).audienceMeasurement) {
    return;
  }
  const [payload, tenantId] = await Promise.all([getPayloadClient(), findTenantId(tenant)]);
  await countPageView(payload, tenantId, countedPath(path), now);
  const domain = referrerDomain(view?.referrer, new URL(origin).hostname);
  if (domain !== null) {
    await countReferrer(payload, tenantId, domain, now);
  }
}

/** The body as text, or null once it is bigger than a page view can be: the rest is not read. */
async function readSmallBody(request: Request): Promise<string | null> {
  if (request.body === null) {
    return null;
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return text + decoder.decode();
    }
    size += value.byteLength;
    if (size > MAX_PAGE_VIEW_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

function parseBody(body: string | null): { path?: unknown; referrer?: unknown } | null {
  if (body === null) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(body);
    return typeof value === "object" ? value : null;
  } catch {
    // Not from our component: ignored like any other stranger's message.
    return null;
  }
}

/** The kind of failure only: a failed SQL statement quotes its values, which here are the page and the referrer. */
function logFailure(tenant: TenantSlug, error: unknown): void {
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  const code = typeof cause === "object" && cause !== null && "code" in cause ? cause.code : null;
  getLogger().warn(
    {
      operation: "analytics.pageView",
      tenant,
      error: error instanceof Error ? error.name : "unknown",
      ...(typeof code === "string" ? { code } : {}),
    },
    "page view not counted",
  );
}
