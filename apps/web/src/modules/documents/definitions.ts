import type { DeployEnv } from "../../lib/env";
import type { TenantSlug } from "../core";

/**
 * Official documents of the association (Task 5.7; CB-08). Free of Payload and Next.js imports: shared by the
 * collection, the page and the tests. Categories are PROVISIONAL until the PO validates them
 * (docs/modules/documents.md); adding or removing one needs a migration.
 */

/** The documents belong to the association: the academy's hosts and staff have none. */
export const DOCUMENTS_SITE: TenantSlug = "careerboost";

/** The public list; a document is at `/documents/<id>`. */
export const DOCUMENTS_PATH = "/documents";

/** In the order of the page. */
export const DOCUMENT_CATEGORIES = [
  { value: "statutes", label: "Statuts et règlement" },
  { value: "generalMeetings", label: "Assemblées générales" },
  { value: "activityReports", label: "Rapports d’activité" },
  { value: "financialReports", label: "Comptes annuels" },
  { value: "other", label: "Autres documents" },
] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number]["value"];

export const PDF_MIME_TYPE = "application/pdf";

const MEGABYTE = 1024 * 1024;
// Below the 10 MB a request may hold (Next.js, Payload), so that a slightly heavy file gets our message, not an error.
const MAX_MEGABYTES = 8;
export const MAX_DOCUMENT_BYTES = MAX_MEGABYTES * MEGABYTE;

/**
 * Why a file cannot be an official document, in French for the person uploading it, or null when it can. Looks at the
 * first bytes, not only at the name: a renamed image or web page is refused. Payload then checks the end of the PDF.
 */
export function documentFileProblem(file: {
  readonly name: string;
  readonly size: number;
  readonly data: Uint8Array;
}): string | null {
  if (file.size > MAX_DOCUMENT_BYTES) {
    return `Fichier trop lourd : ${MAX_MEGABYTES} Mo au maximum.`;
  }
  const start = Buffer.from(file.data.subarray(0, 5)).toString("latin1");
  return /\.pdf$/i.test(file.name) && start === "%PDF-"
    ? null
    : "Ce fichier n’est pas un PDF. Exportez le document en PDF, puis recommencez.";
}

/**
 * Why no file can be stored here, in French, or null. Production has no private storage yet (ADR-029): refusing is
 * better than losing the file at the next deployment.
 */
export function documentStorageProblem(deployEnv: DeployEnv): string | null {
  return deployEnv === "production"
    ? "Le stockage des documents n’est pas encore configuré : aucun fichier ne peut être ajouté."
    : null;
}

/** The id in `/documents/<id>`, or null. Nine digits: always a valid database id. */
export function parseDocumentId(value: string): number | null {
  return /^[1-9]\d{0,8}$/.test(value) ? Number(value) : null;
}

const decimal = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

/** « 240 Ko », « 1,2 Mo ». Never « 0 Ko ». */
export function formatFileSize(bytes: number): string {
  const kilobytes = Math.max(1, Math.round(bytes / 1024));
  return kilobytes < 1024 ? `${kilobytes} Ko` : `${decimal.format(bytes / MEGABYTE)} Mo`;
}
