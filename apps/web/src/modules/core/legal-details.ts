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

/** The details still empty, in French. */
export function missingReceiptDetails(legal: SiteSetting["legal"]): string[] {
  return Object.entries(REQUIRED_ON_RECEIPTS).flatMap(([field, label]) =>
    legal?.[field as keyof typeof REQUIRED_ON_RECEIPTS]?.trim() ? [] : [label],
  );
}

/**
 * Why « Adhésions ouvertes » or « Dons ouverts » cannot stay ticked, or `true` (ADR-030). In production only: an issued receipt never changes,
 * so a placeholder would stay in it. The payment itself is refused too (membership `mayOpenPayments`).
 */
export function checkPaymentSwitch(
  what: "les adhésions" | "les dons",
  isOn: unknown,
  legal: SiteSetting["legal"],
  deployEnv: string,
): true | string {
  const missing = deployEnv === "production" && isOn === true ? missingReceiptDetails(legal) : [];
  return (
    missing.length === 0 ||
    `Avant d’ouvrir ${what}, complétez les « Informations légales » ci-dessus : ${missing.join(", ")}. Elles figurent sur les reçus, qui ne peuvent plus changer une fois émis.`
  );
}
