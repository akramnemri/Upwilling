import { z } from "zod";

import { TENANT_SLUGS } from "../modules/core";

/**
 * Server environment, validated once at startup (instrumentation.ts) so a misconfigured container
 * fails immediately instead of on the first request that needs a value.
 *
 * Every variable added here must also be documented in `.env.example`.
 * Never read `process.env` elsewhere in server code: use `getEnv()`.
 */
const R2_VARIABLES = [
  "R2_ENDPOINT",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_PUBLIC_BUCKET",
] as const;

const siteUrlSchema = z
  .url({ protocol: /^https?$/ })
  .regex(/^https?:\/\/[^/]+$/, "must be an origin such as https://upwilling.fr (no path)");

/** The variable holding each site's public address. */
export const SITE_URL_VARIABLES = {
  upwilling: "SITE_URL_UPWILLING",
  careerboost: "SITE_URL_CAREERBOOST",
} as const satisfies Record<(typeof TENANT_SLUGS)[number], string>;

/** Stripe variables of each site: two separate accounts (ADR-011). */
export const STRIPE_SECRET_KEY_VARIABLES = {
  upwilling: "STRIPE_SECRET_KEY__UPWILLING",
  careerboost: "STRIPE_SECRET_KEY__CAREERBOOST",
} as const satisfies Record<(typeof TENANT_SLUGS)[number], string>;
export const STRIPE_WEBHOOK_SECRET_VARIABLES = {
  upwilling: "STRIPE_WEBHOOK_SECRET__UPWILLING",
  careerboost: "STRIPE_WEBHOOK_SECRET__CAREERBOOST",
} as const satisfies Record<(typeof TENANT_SLUGS)[number], string>;

const stripeSecretKeySchema = z
  .string()
  .regex(/^(sk|rk)_(test|live)_\w+$/, "must be a Stripe secret key (sk_... or rk_...)")
  .optional();
const stripeWebhookSecretSchema = z
  .string()
  .regex(/^whsec_\w+$/, "must be a Stripe webhook secret (whsec_...)")
  .optional();

/** Cloudflare's published Turnstile test keys all start like this (1x, 2x, 3x followed by zeros). */
export function isTurnstileTestKey(value: string): boolean {
  return /^[123]x0{10}/.test(value);
}

const envSchema = z
  .object({
    DEPLOY_ENV: z.enum(["local", "recette", "production"]),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug"]).default("info"),
    // Container role (01_ARCHITECTURE.md §5.3). Unset means "serve every role", allowed only locally.
    // `migrate` is the one-off container the deploy agent runs before switching releases (Task 3.1b).
    APP_ROLE: z.enum(["web", "cms", "worker", "migrate"]).optional(),
    // The one site a `web` container serves.
    SITE: z.enum(TENANT_SLUGS).optional(),
    // Commit the image was built from, baked in by the publish workflow (Task 1.5). Never set by hand.
    APP_VERSION: z
      .string()
      .regex(/^([0-9a-f]{40}|local)$/, "must be a full commit SHA or local")
      .default("local"),
    // Payload (Task 3.1). Required by the web (Task 3.2), cms and migrate (Task 3.1b) and worker (Task 3.4a) roles. Locally optional: Payload itself
    // refuses to start without them (src/lib/payload-settings.ts), while public pages keep working.
    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\//, "must be a postgres:// connection URL")
      .optional(),
    // Signs Payload's login tokens. Generated per environment, never shared between environments.
    PAYLOAD_SECRET: z.string().min(32, "must be at least 32 characters").optional(),
    // Folder for uploaded media when R2 is not configured (ADR-008 update, Task 3.1).
    MEDIA_DIR: z.string().optional(),
    // Folder for the association's official documents, private ones included (ADR-029, Task 5.7).
    DOCUMENTS_DIR: z.string().optional(),
    // Folder for the private files of the academy's online courses (ADR-033, Task 8.1).
    COURSE_FILES_DIR: z.string().optional(),
    // Analytics database (ADR-044, Task 9.2), written by the worker only. Unset means no copy is made. The password is apart so that
    // no address holds one on a server; it replaces the one of the address, if any.
    ANALYTICS_DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\//, "must be a postgres:// connection URL")
      .optional(),
    ANALYTICS_DATABASE_PASSWORD: z.string().optional(),
    // Folder of the worker for the daily Markdown export of the published courses (ADR-041, Task 8.5).
    COURSE_EXPORTS_DIR: z.string().optional(),
    // Cloudflare R2 (ADR-008): all four or none. None means media stay in MEDIA_DIR.
    R2_ENDPOINT: z.url({ protocol: /^https$/ }).optional(),
    R2_ACCESS_KEY_ID: z.string().optional(),
    R2_SECRET_ACCESS_KEY: z.string().optional(),
    R2_PUBLIC_BUCKET: z.string().optional(),
    // Public address of that bucket, for the site containers only (ADR-008 update, Task 5.9): visitors' browsers then
    // load images from it. Goes into the Content-Security-Policy: an exact origin, nothing else. Unset means each site
    // serves the files itself.
    MEDIA_PUBLIC_URL: z
      .string()
      .regex(
        /^https?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*(:\d+)?$/,
        "must be an origin such as https://media.upwilling.fr (no path, no final slash)",
      )
      .optional(),
    // Outgoing email over SMTP (ADR-012, Task 3.4a), used by the worker only: Mailpit locally and on recette,
    // Brevo's SMTP relay in production. Unset locally means Payload prints emails to the log instead.
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
    // "true" = TLS from the first byte (port 465); "false" = plain or STARTTLS when the server offers it.
    SMTP_SECURE: z.enum(["true", "false"]).default("false"),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    EMAIL_FROM_ADDRESS: z.email().optional(),
    EMAIL_FROM_NAME: z.string().default("UpWilling"),
    // Domain of the session cookie (ADR-006). Unset means host-only: each site and the admin keep their own session,
    // and no other server under the same domain receives it. Unset locally and in production; recette may share it
    // on the tailnet's `ts.net` domain (ADR-025), which browsers treat as a registrable domain.
    AUTH_COOKIE_DOMAIN: z
      .string()
      .regex(/^\.?[a-z0-9-]+(\.[a-z0-9-]+)+$/, "must be a domain such as .upwilling.fr")
      .optional(),
    // Public address of each site, used for links in emails (Task 3.4b). Never derived from the request's Host:
    // on recette the proxy rewrites it to a name nobody can open (ADR-025). Origin only, no path.
    // Locally they default to http://<site>.localhost:3000.
    SITE_URL_UPWILLING: siteUrlSchema.optional(),
    SITE_URL_CAREERBOOST: siteUrlSchema.optional(),
    // On a deployed web container, the public address of the OTHER site, for links to its news (Task 5.3). Not the
    // other SITE_URL_*: those are also the origins trusted with the session cookie (core `allowedOrigins`).
    OTHER_SITE_URL: siteUrlSchema.optional(),
    // Public address of the admin (Task 3.4c), for the link in a password reset asked from the admin's own
    // « forgot password » page. Same rules as the site addresses; locally it defaults to http://admin.localhost:3000.
    ADMIN_URL: siteUrlSchema.optional(),
    // Cloudflare Turnstile on the sign-up form (Task 3.4e). Both or none. Unset outside production means
    // Cloudflare's published always-pass test keys (plan D3): locally, in CI and on recette until a real widget
    // exists. The site key is public (sent to the page at request time); the secret key never leaves the server.
    TURNSTILE_SITE_KEY: z
      .string()
      .regex(/^[0-9A-Za-z_-]{10,100}$/, "must be a Turnstile site key")
      .optional(),
    TURNSTILE_SECRET_KEY: z
      .string()
      .regex(/^[0-9A-Za-z_-]{10,200}$/, "must be a Turnstile secret key")
      .optional(),
    // Stripe (ADR-011), one account per site. A site without its secret key sells nothing online; without its
    // webhook secret the cms container refuses that account's events. Web containers need their own site's secret
    // key only, the cms the webhook secrets only.
    STRIPE_SECRET_KEY__UPWILLING: stripeSecretKeySchema,
    STRIPE_SECRET_KEY__CAREERBOOST: stripeSecretKeySchema,
    STRIPE_WEBHOOK_SECRET__UPWILLING: stripeWebhookSecretSchema,
    STRIPE_WEBHOOK_SECRET__CAREERBOOST: stripeWebhookSecretSchema,
    // Address of the Stripe simulator (scripts/stripe-simulator.ts). Unset = the real Stripe.
    STRIPE_API_URL: siteUrlSchema.optional(),
  })
  .superRefine((env, ctx) => {
    // A deployed container without a role would serve every host: the opposite of fault isolation.
    if (env.APP_ROLE === undefined && env.DEPLOY_ENV !== "local") {
      ctx.addIssue({
        code: "custom",
        path: ["APP_ROLE"],
        message: "is missing (required when DEPLOY_ENV is recette or production)",
      });
    }
    if (env.APP_ROLE === "web" && env.SITE === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["SITE"],
        message: "is missing (required when APP_ROLE is web)",
      });
    }
    if (env.APP_ROLE !== "web" && env.SITE !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["SITE"],
        message: "is invalid: only allowed when APP_ROLE is web",
      });
    }
    if (
      env.APP_ROLE === "web" ||
      env.APP_ROLE === "cms" ||
      env.APP_ROLE === "migrate" ||
      env.APP_ROLE === "worker"
    ) {
      for (const variable of ["DATABASE_URL", "PAYLOAD_SECRET"] as const) {
        if (env[variable] === undefined) {
          ctx.addIssue({
            code: "custom",
            path: [variable],
            message: `is missing (required when APP_ROLE is ${env.APP_ROLE})`,
          });
        }
      }
    }
    // A deployed site builds absolute links (account emails) from its own public address.
    if (env.APP_ROLE === "web" && env.SITE !== undefined && env.DEPLOY_ENV !== "local") {
      const variable = SITE_URL_VARIABLES[env.SITE];
      if (env[variable] === undefined) {
        ctx.addIssue({
          code: "custom",
          path: [variable],
          message: `is missing (required when APP_ROLE is web for ${env.SITE} outside local)`,
        });
      }
    }
    // The worker's emails link to both sites: reservations to the academy (Task 6.2), receipts to the association (Task 5.5).
    if (env.APP_ROLE === "worker" && env.DEPLOY_ENV !== "local") {
      for (const variable of Object.values(SITE_URL_VARIABLES)) {
        if (env[variable] === undefined) {
          ctx.addIssue({
            code: "custom",
            path: [variable],
            message: "is missing (required when APP_ROLE is worker outside local)",
          });
        }
      }
    }
    // The admin's password reset emails link back to the admin (Task 3.4c).
    if (env.APP_ROLE === "cms" && env.DEPLOY_ENV !== "local" && env.ADMIN_URL === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["ADMIN_URL"],
        message: "is missing (required when APP_ROLE is cms outside local)",
      });
    }
    if (env.MEDIA_PUBLIC_URL !== undefined) {
      // The cms keeps Payload's own addresses: an absolute one sent back by its forms would be saved for good.
      if (env.APP_ROLE !== "web") {
        ctx.addIssue({
          code: "custom",
          path: ["MEDIA_PUBLIC_URL"],
          message: "is invalid: only allowed when APP_ROLE is web",
        });
      }
      if (env.DEPLOY_ENV !== "local" && !env.MEDIA_PUBLIC_URL.startsWith("https://")) {
        ctx.addIssue({
          code: "custom",
          path: ["MEDIA_PUBLIC_URL"],
          message: "is invalid: must use https outside local",
        });
      }
      if (/\.r2\.cloudflarestorage\.com(:|$)/.test(env.MEDIA_PUBLIC_URL)) {
        ctx.addIssue({
          code: "custom",
          path: ["MEDIA_PUBLIC_URL"],
          message:
            "is invalid: this is R2's private API (R2_ENDPOINT); use the bucket's public domain",
        });
      }
    }
    // ADR-008: production media live on R2. A production cms without it would write uploads into its own
    // container, where a redeploy loses them.
    if (
      env.DEPLOY_ENV === "production" &&
      env.APP_ROLE === "cms" &&
      env.R2_ENDPOINT === undefined
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["R2_ENDPOINT"],
        message: "is missing (production media must be on R2, ADR-008)",
      });
    }
    // The worker sends every email (ADR-012): a deployed one without SMTP would drop them silently.
    if (env.APP_ROLE === "worker" && env.DEPLOY_ENV !== "local" && env.SMTP_HOST === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["SMTP_HOST"],
        message: "is missing (required when APP_ROLE is worker outside local)",
      });
    }
    if (env.SMTP_HOST !== undefined && env.EMAIL_FROM_ADDRESS === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["EMAIL_FROM_ADDRESS"],
        message: "is missing (required when SMTP_HOST is set)",
      });
    }
    if ((env.SMTP_USER === undefined) !== (env.SMTP_PASSWORD === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [env.SMTP_USER === undefined ? "SMTP_USER" : "SMTP_PASSWORD"],
        message: "is missing (SMTP_USER and SMTP_PASSWORD are set together or not at all)",
      });
    }
    if ((env.TURNSTILE_SITE_KEY === undefined) !== (env.TURNSTILE_SECRET_KEY === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [
          env.TURNSTILE_SITE_KEY === undefined ? "TURNSTILE_SITE_KEY" : "TURNSTILE_SECRET_KEY",
        ],
        message:
          "is missing (TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are set together or not at all)",
      });
    }
    // Production sites take real sign-ups: the test keys would let every bot through (Task 3.4e).
    if (env.DEPLOY_ENV === "production" && env.APP_ROLE === "web") {
      for (const variable of ["TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"] as const) {
        const value = env[variable];
        if (value === undefined || isTurnstileTestKey(value)) {
          ctx.addIssue({
            code: "custom",
            path: [variable],
            message:
              value === undefined
                ? "is missing (required in production for web, Task 3.4e)"
                : "is invalid: Cloudflare's test keys are not allowed in production",
          });
        }
      }
    }
    // ADR-011 update, D5: production never takes simulated money, and no other environment touches real money.
    if (env.DEPLOY_ENV === "production" && env.STRIPE_API_URL !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["STRIPE_API_URL"],
        message: "is invalid: the Stripe simulator is not allowed in production",
      });
    }
    const allowedMode = env.DEPLOY_ENV === "production" ? "live" : "test";
    for (const variable of Object.values(STRIPE_SECRET_KEY_VARIABLES)) {
      const key = env[variable];
      if (key !== undefined && key.split("_")[1] !== allowedMode) {
        ctx.addIssue({
          code: "custom",
          path: [variable],
          message:
            allowedMode === "live"
              ? "is invalid: Stripe test keys are not allowed in production"
              : "is invalid: Stripe live keys are only allowed in production",
        });
      }
    }
    const r2Variables = R2_VARIABLES.filter((variable) => env[variable] !== undefined);
    if (r2Variables.length > 0 && r2Variables.length < R2_VARIABLES.length) {
      for (const variable of R2_VARIABLES.filter((name) => env[name] === undefined)) {
        ctx.addIssue({
          code: "custom",
          path: [variable],
          message: "is missing (the R2 variables are set together or not at all)",
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;
export type DeployEnv = Env["DEPLOY_ENV"];
export type LogLevel = Env["LOG_LEVEL"];

export class EnvValidationError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(
      [
        "Invalid environment configuration:",
        ...problems.map((problem) => `  - ${problem}`),
        "See .env.example for the expected variables.",
      ].join("\n"),
    );
    this.name = "EnvValidationError";
  }
}

/** Validates a raw environment. Error messages name variables but never echo their values (they may be secrets). */
export function parseEnv(rawSource: Readonly<Record<string, string | undefined>>): Env {
  // An empty value (`LOG_LEVEL=` in a .env file) means "not set", so defaults and "missing" messages apply.
  const source = Object.fromEntries(
    Object.entries(rawSource).filter(([, value]) => value !== undefined && value !== ""),
  );
  const result = envSchema.safeParse(source);
  if (result.success) {
    return result.data;
  }

  const problems = result.error.issues.map((issue) => {
    const variable = issue.path.join(".") || "(root)";
    if (issue.code === "custom") {
      // Cross-variable rules carry their own complete wording.
      return `${variable} ${issue.message}`;
    }
    return source[variable] === undefined
      ? `${variable} is missing`
      : `${variable} is invalid: ${describeIssue(issue)}`;
  });
  throw new EnvValidationError(problems);
}

function describeIssue(issue: z.core.$ZodIssue): string {
  if (issue.code === "invalid_value") {
    return `expected one of ${issue.values.map((value) => JSON.stringify(value)).join(", ")}`;
  }
  return issue.message;
}

let cachedEnv: Env | undefined;

export function getEnv(): Env {
  cachedEnv ??= parseEnv(process.env);
  return cachedEnv;
}
