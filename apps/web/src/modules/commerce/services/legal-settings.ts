import type { Payload, PayloadRequest } from "payload";

import { getEnv, type DeployEnv } from "../../../lib/env";
import { AppError } from "../../../lib/errors";
import type { TenantSlug } from "../../core";
import { toBankDetails, type BankDetails } from "../bank-details";

export const VAT_REGIMES = [
  { value: "exempt_training", label: "Formation exonérée de TVA" },
  { value: "not_applicable", label: "TVA non applicable" },
  { value: "standard", label: "TVA au taux normal" },
] as const;

/** Legal and tax choices of one legal entity (ADR-011 update, D4; questions in docs/phase0/po-legal-brief.md). */
export type LegalSettings = {
  /** The accountant and the lawyer have validated every value below. */
  confirmed: boolean;
  vatRegime: (typeof VAT_REGIMES)[number]["value"];
  /** Printed on invoices when no VAT is charged. */
  vatMention: string;
  paymentTermsDays: number;
  /** Days during which someone paying for their own training may withdraw, and pays nothing. */
  withdrawalDays: number;
  /** Most that may be asked once that delay is over, in percent of the price. */
  firstPaymentMaxPercent: number;
  individualsPayOnline: boolean;
  /** Where companies send their transfers (Task 7.3). Null until it is complete. */
  bank: BankDetails | null;
};

/** Provisional, used until someone fills in « Réglages de vente ». Never confirmed, so never enough in production. */
const COMMON_DEFAULTS = {
  confirmed: false,
  paymentTermsDays: 30,
  withdrawalDays: 14,
  firstPaymentMaxPercent: 30,
  individualsPayOnline: false,
  bank: null,
} as const;

export const DEFAULT_LEGAL_SETTINGS: Readonly<Record<TenantSlug, LegalSettings>> = {
  upwilling: {
    ...COMMON_DEFAULTS,
    vatRegime: "exempt_training",
    vatMention: "Exonération de TVA, article 261-4-4° a du CGI",
  },
  careerboost: {
    ...COMMON_DEFAULTS,
    vatRegime: "not_applicable",
    vatMention: "[Mention relative à la TVA à confirmer]",
  },
};

/** System read (`overrideAccess`): visitors may not read these settings, and the caller resolved the site itself. */
export async function findLegalSettings(
  payload: Payload,
  site: { tenant: TenantSlug; tenantId: number },
  req?: PayloadRequest,
): Promise<LegalSettings> {
  const { docs } = await payload.find({
    collection: "commerce-settings",
    where: { tenant: { equals: site.tenantId } },
    depth: 0,
    limit: 1,
    overrideAccess: true,
    ...(req === undefined ? {} : { req }),
  });
  const stored = docs[0];
  if (stored === undefined) {
    return DEFAULT_LEGAL_SETTINGS[site.tenant];
  }
  return {
    confirmed: stored.confirmed === true,
    vatRegime: stored.vatRegime,
    vatMention: stored.vatMention,
    paymentTermsDays: stored.paymentTermsDays,
    withdrawalDays: stored.withdrawalDays,
    firstPaymentMaxPercent: stored.firstPaymentMaxPercent,
    individualsPayOnline: stored.individualsPayOnline === true,
    bank: toBankDetails(stored),
  };
}

/** In production nothing is sold for a legal entity whose settings are not confirmed (ADR-011 update, D5). */
export async function assertSiteMaySell(
  payload: Payload,
  site: { tenant: TenantSlug; tenantId: number },
  deployEnv: DeployEnv = getEnv().DEPLOY_ENV,
  req?: PayloadRequest,
): Promise<void> {
  if (deployEnv !== "production") {
    return;
  }
  if (!(await findLegalSettings(payload, site, req)).confirmed) {
    throw new AppError("SERVICE_UNAVAILABLE", "Le paiement en ligne n’est pas encore ouvert.", {
      status: 503,
      context: { tenant: site.tenant, reason: "legal settings not confirmed" },
    });
  }
}
