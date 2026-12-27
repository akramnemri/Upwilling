import type { Order } from "../../src/payload-types";

/** A company's purchase order for three people. Synthetic. */
export function sampleOrder(): Order {
  return {
    id: 1,
    tenant: 1,
    reference: "order-sample-1",
    status: "confirmed",
    method: "purchase_order",
    sessionRef: "session-1",
    sessionLabel: "Formation Exemple (session du 1er au 3 février 2027)",
    unitPriceCents: 90_000,
    totalCents: 270_000,
    currency: "eur",
    customerName: "Entreprise Exemple SARL",
    customerEmail: "achats@example.test",
    customerAddress: "3 avenue de l'Exemple\n00000 Ville-Exemple",
    customerSiren: "000000003",
    customerVatNumber: "FR00 000 000 003",
    purchaseOrderNumber: "BC-2027-042",
    paymentTermsDays: 45,
    participants: [
      { name: "Participante Une", email: "participante.une@example.test" },
      { name: "Participant Deux", email: "participant.deux@example.test" },
      { name: "Participante Trois", email: "participante.trois@example.test" },
    ],
    createdAt: "2027-01-10T09:00:00.000Z",
    updatedAt: "2027-01-10T09:00:00.000Z",
  };
}
