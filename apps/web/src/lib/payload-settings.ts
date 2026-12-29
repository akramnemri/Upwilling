import path from "node:path";

import { allowedOrigins } from "../modules/core/tenancy/site-url";
import { EnvValidationError, getEnv } from "./env";

/** Cloudflare R2 bucket for public media (ADR-008). */
export type R2Settings = {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBucket: string;
};

/** Outgoing email over SMTP (ADR-012, Task 3.4a). */
export type EmailSettings = {
  host: string;
  port: number;
  secure: boolean;
  /** Both or neither: Mailpit needs no login, Brevo's relay does. */
  auth: { user: string; pass: string } | undefined;
  fromAddress: string;
  fromName: string;
};

/** The session cookie (ADR-006, Task 3.4b). */
export type AuthCookieSettings = {
  /** Undefined: host-only (local). Otherwise shared by both sites and the admin. */
  domain: string | undefined;
  /** HTTPS everywhere but local (*.localhost over plain http). */
  secure: boolean;
};

export type PayloadSettings = {
  databaseUrl: string;
  secret: string;
  /** Where uploads are written when R2 is not configured. */
  mediaDir: string;
  /** Where the official documents are written, private ones included (ADR-029). Never inside `mediaDir`. */
  documentsDir: string;
  /** Where the private files of the courses are written (ADR-033). Apart from both folders above. */
  courseFilesDir: string;
  /** Where the worker keeps its exports of the courses (ADR-041). Undefined outside local without COURSE_EXPORTS_DIR. */
  courseExportsDir: string | undefined;
  /** Undefined until the Cloudflare account exists: media then stay in `mediaDir`. */
  r2: R2Settings | undefined;
  /** Where visitors' browsers load the media from. Undefined: from the site itself. */
  mediaPublicUrl: string | undefined;
  /** Undefined when SMTP_HOST is unset (web and cms containers, local runs without Mailpit). */
  email: EmailSettings | undefined;
  authCookies: AuthCookieSettings;
  /** Payload's CSRF allowlist (Task 3.4d): origins whose requests may use the session cookie. */
  csrfOrigins: string[];
};

// Default local upload folder: apps/web/media (gitignored). Resolved from the working directory, which is
// apps/web for `pnpm dev`, the Payload CLI and the tests.
const DEFAULT_MEDIA_DIR = "media";
// Same for the official documents: apps/web/documents.
const DEFAULT_DOCUMENTS_DIR = "documents";
// Same for the course files: apps/web/course-files.
const DEFAULT_COURSE_FILES_DIR = "course-files";
// Same for the course exports: apps/web/course-exports.
const DEFAULT_COURSE_EXPORTS_DIR = "course-exports";

// `next build` imports every route module, so payload.config.ts is evaluated at build time too, where no
// runtime environment exists (the Docker build has none on purpose). Building never opens a database
// connection, so placeholders are safe there; at runtime the real values are validated below.
const NEXT_BUILD_PHASE = "phase-production-build";

/** Every file under the media folder is public: a private folder there would be public too. */
function isSameOrInside(parent: string, folder: string): boolean {
  const relative = path.relative(parent, folder);
  return relative === "" || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== "..");
}

/**
 * Payload's configuration values, validated. Throws an EnvValidationError naming every missing variable,
 * so a local run without a database fails with a clear message instead of a connection error.
 */
export function getPayloadSettings(): PayloadSettings {
  // NEXT_PHASE is set by Next.js itself, not by us: the one other process.env read in server code.
  if (process.env.NEXT_PHASE === NEXT_BUILD_PHASE) {
    return {
      databaseUrl: "postgres://build-placeholder",
      secret: "build-placeholder",
      mediaDir: DEFAULT_MEDIA_DIR,
      documentsDir: DEFAULT_DOCUMENTS_DIR,
      courseFilesDir: DEFAULT_COURSE_FILES_DIR,
      courseExportsDir: undefined,
      r2: undefined,
      mediaPublicUrl: undefined,
      email: undefined,
      authCookies: { domain: undefined, secure: true },
      csrfOrigins: [],
    };
  }

  const env = getEnv();
  const missing = (["DATABASE_URL", "PAYLOAD_SECRET"] as const).filter(
    (variable) => env[variable] === undefined,
  );
  if (env.DATABASE_URL === undefined || env.PAYLOAD_SECRET === undefined) {
    throw new EnvValidationError(
      missing.map((variable) => `${variable} is missing (Payload needs it)`),
    );
  }

  const mediaDir = path.resolve(env.MEDIA_DIR ?? DEFAULT_MEDIA_DIR);
  const documentsDir = path.resolve(env.DOCUMENTS_DIR ?? DEFAULT_DOCUMENTS_DIR);
  if (isSameOrInside(mediaDir, documentsDir)) {
    throw new EnvValidationError(["DOCUMENTS_DIR is invalid: it must be outside MEDIA_DIR"]);
  }
  const courseFilesDir = path.resolve(env.COURSE_FILES_DIR ?? DEFAULT_COURSE_FILES_DIR);
  if (isSameOrInside(mediaDir, courseFilesDir)) {
    throw new EnvValidationError(["COURSE_FILES_DIR is invalid: it must be outside MEDIA_DIR"]);
  }
  // The association's site reads the documents folder: the academy's files must not be there.
  if (isSameOrInside(documentsDir, courseFilesDir)) {
    throw new EnvValidationError(["COURSE_FILES_DIR is invalid: it must be outside DOCUMENTS_DIR"]);
  }

  // A container's own disk is lost at each deployment: outside local, no folder means no export.
  const exportsDir =
    env.COURSE_EXPORTS_DIR ?? (env.DEPLOY_ENV === "local" ? DEFAULT_COURSE_EXPORTS_DIR : undefined);
  const courseExportsDir = exportsDir === undefined ? undefined : path.resolve(exportsDir);
  if (
    courseExportsDir !== undefined &&
    [mediaDir, documentsDir, courseFilesDir].some((dir) => isSameOrInside(dir, courseExportsDir))
  ) {
    throw new EnvValidationError([
      "COURSE_EXPORTS_DIR is invalid: it must be outside MEDIA_DIR, DOCUMENTS_DIR and COURSE_FILES_DIR",
    ]);
  }

  return {
    databaseUrl: env.DATABASE_URL,
    secret: env.PAYLOAD_SECRET,
    mediaDir,
    documentsDir,
    courseFilesDir,
    courseExportsDir,
    // parseEnv guarantees the four R2 variables are all set or all unset.
    r2:
      env.R2_ENDPOINT !== undefined &&
      env.R2_ACCESS_KEY_ID !== undefined &&
      env.R2_SECRET_ACCESS_KEY !== undefined &&
      env.R2_PUBLIC_BUCKET !== undefined
        ? {
            endpoint: env.R2_ENDPOINT,
            accessKeyId: env.R2_ACCESS_KEY_ID,
            secretAccessKey: env.R2_SECRET_ACCESS_KEY,
            publicBucket: env.R2_PUBLIC_BUCKET,
          }
        : undefined,
    mediaPublicUrl: env.MEDIA_PUBLIC_URL,
    // parseEnv guarantees a sender address whenever SMTP_HOST is set.
    email:
      env.SMTP_HOST !== undefined && env.EMAIL_FROM_ADDRESS !== undefined
        ? {
            host: env.SMTP_HOST,
            port: env.SMTP_PORT,
            secure: env.SMTP_SECURE === "true",
            auth:
              env.SMTP_USER !== undefined && env.SMTP_PASSWORD !== undefined
                ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
                : undefined,
            fromAddress: env.EMAIL_FROM_ADDRESS,
            fromName: env.EMAIL_FROM_NAME,
          }
        : undefined,
    authCookies: { domain: env.AUTH_COOKIE_DOMAIN, secure: env.DEPLOY_ENV !== "local" },
    csrfOrigins: allowedOrigins(env),
  };
}
