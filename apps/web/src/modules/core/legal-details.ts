import type { SiteSetting } from "../../payload-types";
import type { TenantSlug } from "./tenancy/hosts";

/** A detail nobody entered yet stays visible. */
export const missingLegalValue = (what: string): string => `[À compléter : ${what}]`;
export const legalValueOr = (value: string | null | undefined, what: string): string =>
  value?.trim() ? value.trim().replace(/\s*\n\s*/g, ", ") : missingLegalValue(what);

/** Who the organization is, one detail per line; each missing one is a placeholder. */
export function legalIdentity(tenant: TenantSlug, legal: SiteSetting["legal"] | null): string[] {
  return [
    legalValueOr(legal?.entityName, "raison sociale"),
    legalValueOr(legal?.legalForm, "forme juridique"),
    legalValueOr(legal?.address, "adresse du siège"),
    legalValueOr(legal?.registration, "numéro d’immatriculation"),
    // Only the academy is a training organization (01_ARCHITECTURE.md §6).
    ...(tenant === "upwilling"
      ? [legalValueOr(legal?.trainingDeclaration, "déclaration d’activité de formation")]
      : []),
  ];
}

/** What a document given to a payer must say about who was paid. Fields of « Informations légales ». */
const REQUIRED_ON_RECEIPTS = {
  entityName: "raison sociale",
  address: "adresse du siège",
  registration: "immatriculation",
} as const;

/** What a company must be told about the academy it pays (Task 7.1), and what its invoice will say (Task 7.4). */
const REQUIRED_ON_INVOICES = {
  ...REQUIRED_ON_RECEIPTS,
  legalForm: "forme juridique",
  trainingDeclaration: "déclaration d’activité de formation",
} as const;

type LegalField = keyof typeof REQUIRED_ON_INVOICES;

const missingDetails = (
  required: Partial<Record<LegalField, string>>,
  legal: SiteSetting["legal"],
): string[] =>
  Object.entries(required).flatMap(([field, label]) =>
    legal?.[field as LegalField]?.trim() ? [] : [label],
  );

/** The details still empty, in French. */
export const missingReceiptDetails = (legal: SiteSetting["legal"]): string[] =>
  missingDetails(REQUIRED_ON_RECEIPTS, legal);
export const missingInvoiceDetails = (legal: SiteSetting["legal"]): string[] =>
  missingDetails(REQUIRED_ON_INVOICES, legal);

/**
 * Why a switch that opens payments cannot stay ticked, or `true` (ADR-030). In production only: an issued receipt or invoice never
 * changes, so a placeholder would stay in it. The payment itself is refused too (membership `mayOpenPayments`, catalog
 * `companyOrdersOpen`).
 */
export function checkPaymentSwitch(
  what: "les adhésions" | "les dons" | "les commandes d’entreprises" | "les paiements par virement",
  isOn: unknown,
  legal: SiteSetting["legal"],
  deployEnv: string,
): true | string {
  const [documents, missingFor] =
    what === "les commandes d’entreprises" || what === "les paiements par virement"
      ? ([
          "les factures, qui ne peuvent plus changer une fois émises",
          missingInvoiceDetails,
        ] as const)
      : (["les reçus, qui ne peuvent plus changer une fois émis", missingReceiptDetails] as const);
  const missing = deployEnv === "production" && isOn === true ? missingFor(legal) : [];
  return (
    missing.length === 0 ||
    `Avant d’ouvrir ${what}, complétez les « Informations légales » ci-dessus : ${missing.join(", ")}. Elles figurent sur ${documents}.`
  );
}
