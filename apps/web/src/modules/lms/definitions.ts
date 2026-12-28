import type { DeployEnv } from "../../lib/env";
import { PREVIEW_PATH_PREFIX, type TenantSlug } from "../core";

/**
 * Online courses of the academy (Task 8.1). Free of Payload and Next.js imports: shared by the collections, the
 * preview and the tests.
 */

/** Courses belong to the academy: the association's hosts and staff have none. */
export const LMS_SITE: TenantSlug = "upwilling";

/** Languages of a code block. The stored value is the name used after ``` in Markdown (import: Task 8.5). */
export const CODE_LANGUAGES = [
  { value: "c", label: "C" },
  { value: "cpp", label: "C++" },
  { value: "python", label: "Python" },
  { value: "bash", label: "Terminal" },
  { value: "makefile", label: "Makefile" },
  { value: "devicetree", label: "Device tree" },
  { value: "text", label: "Texte" },
] as const;

export const CALLOUT_KINDS = [
  { value: "info", label: "Information" },
  { value: "tip", label: "Astuce" },
  { value: "warning", label: "Attention" },
] as const;

const MEGABYTE = 1024 * 1024;
// Below the 10 MB a request may hold (Next.js, Payload), so that a slightly heavy file gets our message, not an error.
const MAX_MEGABYTES = 8;
export const MAX_COURSE_FILE_BYTES = MAX_MEGABYTES * MEGABYTE;

/** Images shown in a lesson. No SVG: it can hold scripts. */
export const COURSE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
/** Payload checks that the content of a file matches its type. */
export const COURSE_FILE_TYPES = [
  ...COURSE_IMAGE_TYPES,
  "application/pdf",
  "application/zip",
] as const;

/** Why a course file is refused, in French for the person uploading it, or null. Its type is checked by Payload. */
export function courseFileProblem(file: { readonly size: number }): string | null {
  return file.size > MAX_COURSE_FILE_BYTES
    ? `Fichier trop lourd : ${MAX_MEGABYTES} Mo au maximum.`
    : null;
}

/** Why no file can be stored here, in French, or null. Same rule as the official documents (ADR-029). */
export function courseStorageProblem(deployEnv: DeployEnv): string | null {
  return deployEnv === "production"
    ? "Le stockage des fichiers de cours n’est pas encore configuré : aucun fichier ne peut être ajouté."
    : null;
}

/** The preview of a saved lesson, on the admin host only (core `resolveRoute`); null before the first save. */
export function lessonPreviewPath(lessonId: unknown): string | null {
  return typeof lessonId === "number" || typeof lessonId === "string"
    ? `${PREVIEW_PATH_PREFIX}/lecon/${lessonId}`
    : null;
}

/** The id in a preview address, or null. Nine digits: always a valid database id. */
export function parseLessonId(value: string): number | null {
  return /^[1-9]\d{0,8}$/.test(value) ? Number(value) : null;
}
