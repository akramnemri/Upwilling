/**
 * Synthetic membership plans of the association (Task 5.5), for local use and tests only: names and amounts are invented,
 * and no migration creates any. Called by `seed` in seed-data.ts, with the same rules: existing records are left untouched,
 * and it acts as the system (overrideAccess, no user).
 */
import type { Payload } from "payload";

export const SEED_PLANS = [
  { name: "Étudiant (démonstration)", description: "Montant inventé.", amountCents: 1_000 },
  { name: "Individuel (démonstration)", description: "Montant inventé.", amountCents: 3_000 },
  { name: "Soutien (démonstration)", description: "Montant inventé.", amountCents: 10_000 },
] as const;
/** Being prepared: it must not appear on the site. */
export const SEED_HIDDEN_PLAN = { name: "Formule en préparation", amountCents: 5_000 } as const;

/** Creates the plans unless the association already has some; returns whether it did. */
export async function seedMembershipPlans(
  payload: Payload,
  associationId: number,
): Promise<boolean> {
  const existing = await payload.count({ collection: "membership-plans", overrideAccess: true });
  if (existing.totalDocs > 0) {
    return false;
  }
  const plans = [
    ...SEED_PLANS.map((plan) => ({ ...plan, active: true })),
    { ...SEED_HIDDEN_PLAN, active: false },
  ];
  for (const [position, plan] of plans.entries()) {
    await payload.create({
      collection: "membership-plans",
      data: { ...plan, position, durationMonths: 12, tenant: associationId },
      depth: 0,
      overrideAccess: true,
    });
  }
  return true;
}
