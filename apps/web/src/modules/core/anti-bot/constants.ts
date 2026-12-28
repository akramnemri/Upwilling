/** Turnstile values the browser needs too (no server imports here). Task 3.4e. */
export const TURNSTILE_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js";
/** The hidden field the widget adds to the form (Cloudflare's default name). */
export const TURNSTILE_FIELD = "cf-turnstile-response";
/** Action names: up to 32 characters, letters, digits, `_` and `-`. Checked against siteverify's answer. */
export const TURNSTILE_ACTIONS = {
  signUp: "sign-up",
  contact: "contact",
  volunteer: "volunteer",
  inCompanyRequest: "in-company-request",
  donation: "donation",
} as const;
