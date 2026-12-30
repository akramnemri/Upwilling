import type { Endpoint, PayloadRequest } from "payload";
import { z } from "zod";

import { errorKinds, GENERIC_ERROR_MESSAGE } from "../../../lib/errors";
import { readRecordId } from "../../../lib/http/private-file";
import { getLogger } from "../../../lib/logger";
import type { OrderStatusHandler } from "../../commerce/server";
import { worksOnCatalog } from "../access";
import { parseEuros } from "../company-orders/transfer";
import {
  cancelAwaitedTransfer,
  recordTransfer,
  type RecordedTransfer,
} from "../services/company-transfers";

/**
 * What the managers do with an order by transfer, from its page in the admin (components/TransferPanel.tsx; Task 7.3). On the admin
 * host only: the sites refuse Payload's addresses. Payload has read the session cookie, and ignores one sent from another site.
 */

const answer = (status: number, message: string): Response =>
  Response.json({ message }, { status, headers: { "Cache-Control": "no-store" } });

const isDay = (value: string): boolean => {
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
};
const receivedSchema = z.object({
  amount: z.string().max(30),
  receivedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine(isDay),
});

const REFUSALS: Readonly<Record<Extract<RecordedTransfer, { ok: false }>["reason"], string>> = {
  notFound: "Cette commande n’existe pas, ou elle est payée par carte.",
  wrongDay: "La date doit être entre celle de la commande et aujourd’hui.",
  amountDiffers:
    "Le montant reçu n’est pas celui de la commande : rien n’est enregistré. Contactez le client avant d’aller plus loin.",
  alreadyPaid: "Cette commande est déjà payée : rien n’a changé.",
};

const forManagers =
  (
    operation: string,
    work: (req: PayloadRequest, order: { id: number; managerId: number }) => Promise<Response>,
  ): Endpoint["handler"] =>
  async (req) => {
    const id = readRecordId(String(req.routeParams?.id));
    if (req.user === null) {
      return answer(401, "Votre connexion a expiré : rien n’est enregistré. Reconnectez-vous.");
    }
    if (!(await worksOnCatalog(req, "manager"))) {
      return answer(403, "Seul un responsable de l’académie peut faire cela.");
    }
    if (id === null) {
      return answer(404, REFUSALS.notFound);
    }
    try {
      return await work(req, { id, managerId: req.user.id });
    } catch (error) {
      // Kinds only: a failed SQL query quotes its parameters.
      getLogger().error({ operation, errors: errorKinds(error) }, "company transfer action failed");
      return answer(500, GENERIC_ERROR_MESSAGE);
    }
  };

/** `handlers`: what a paid order gives, the same as for a card (payload.config.ts). */
export const companyTransferEndpoints = (handlers: readonly OrderStatusHandler[]): Endpoint[] => [
  {
    path: "/:id/transfer-received",
    method: "post",
    handler: forManagers("catalog.recordTransfer", async (req, { id, managerId }) => {
      const body: unknown = await req.json?.().catch(() => null);
      const parsed = receivedSchema.safeParse(body);
      const amountCents = parsed.success ? parseEuros(parsed.data.amount) : null;
      if (!parsed.success || amountCents === null) {
        return answer(400, "Indiquez le montant reçu, par exemple 1350,00, et la date.");
      }
      const result = await recordTransfer(
        req.payload,
        id,
        { amountCents, receivedOn: parsed.data.receivedOn, managerId },
        handlers,
      );
      if (!result.ok) {
        return answer(result.reason === "notFound" ? 404 : 409, REFUSALS[result.reason]);
      }
      return answer(
        200,
        result.status === "confirmed"
          ? "Virement enregistré : les places sont confirmées et le client est prévenu."
          : "Virement enregistré, mais les places n’étaient plus gardées : la commande est « À rembourser » et le client est prévenu.",
      );
    }),
  },
  {
    path: "/:id/cancel-transfer",
    method: "post",
    handler: forManagers("catalog.cancelAwaitedTransfer", async (req, { id, managerId }) => {
      const result = await cancelAwaitedTransfer(req.payload, id, managerId);
      if (result.ok) {
        return answer(
          200,
          "Commande annulée : ses places sont libérées et un avoir part au client.",
        );
      }
      return result.reason === "notFound"
        ? answer(404, REFUSALS.notFound)
        : answer(409, "Cette commande est déjà payée : elle ne peut plus être annulée ici.");
    }),
  },
];
