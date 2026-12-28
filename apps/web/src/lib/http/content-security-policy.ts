import type { HostTarget } from "../../modules/core";

/**
 * Content-Security-Policy (Task 5.9): what a page may load and where it may send a form, so that injected text cannot
 * become a script. Set by the proxy on every response; the other security headers are Caddy's
 * (infra/server/caddy/Caddyfile).
 */
export const CSP_HEADER = "content-security-policy";

/** Cloudflare Turnstile: its script, and the frame that script opens (anti-bot/constants.ts). */
const TURNSTILE = "https://challenges.cloudflare.com";
/** A payment form posts to us and is redirected there: browsers check the redirect too. */
const STRIPE_CHECKOUT = "https://checkout.stripe.com";

export type CspRequest = {
  target: HostTarget | null;
  pathname: string;
  /** Fresh for every request: Next.js copies it onto its own inline scripts. */
  nonce: string;
  /** `next dev` compiles modules with eval. */
  development: boolean;
  /** Address of the local Stripe simulator, when there is one. */
  paymentSimulator?: string | undefined;
  /** Origin of the public media bucket, when images come from there (MEDIA_PUBLIC_URL). */
  mediaOrigin?: string | undefined;
};

/** Uploaded files and JSON, not pages: browsers' own PDF viewers may break under a page's policy. */
const isFileOrApi = (pathname: string): boolean =>
  /^\/(api|documents|compte\/adhesion\/recu)\/./.test(pathname);

const join = (directives: Readonly<Record<string, readonly string[]>>): string =>
  Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");

export function contentSecurityPolicy(request: CspRequest): string {
  const { target, pathname, nonce, development, paymentSimulator, mediaOrigin } = request;
  if (target?.kind === "admin") {
    // Payload's own scripts and styles carry no nonce: only what is certain not to disturb the admin. It frames its
    // previews (Caddyfile, admin_frames).
    return join({
      "base-uri": ["'self'"],
      "frame-ancestors": ["'self'"],
      ...(isFileOrApi(pathname) ? {} : { "object-src": ["'none'"], "form-action": ["'self'"] }),
    });
  }
  if (target?.kind !== "site" || isFileOrApi(pathname)) {
    return join({ "base-uri": ["'none'"], "frame-ancestors": ["'none'"] });
  }
  return join({
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      TURNSTILE,
      ...(development ? ["'unsafe-eval'"] : []),
    ],
    // React and next/image write style attributes, which a nonce cannot cover.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": [
      "'self'",
      "data:",
      "blob:",
      ...(mediaOrigin === undefined ? [] : [mediaOrigin]),
    ],
    "frame-src": [TURNSTILE],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": [
      "'self'",
      STRIPE_CHECKOUT,
      ...(paymentSimulator === undefined ? [] : [paymentSimulator]),
    ],
    "frame-ancestors": ["'none'"],
  });
}
