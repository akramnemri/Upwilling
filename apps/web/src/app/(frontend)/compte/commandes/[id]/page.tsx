import { Alert, Badge, Heading, Link, Stack, Text } from "@upwilling/design-system/react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";

import { getPayloadClient } from "../../../../../lib/payload-client";
import {
  COMPANY_ORDER_STATUS_LABELS,
  COMPANY_ORDERS_PATH,
  companyInvoiceHref,
  formatEuros,
  formatMoment,
  formatSessionDates,
  PAYMENT_METHOD_LABELS,
  PAYMENT_PARAM,
} from "../../../../../modules/catalog";
import {
  CompanyOrderButton,
  findOwnCompanyOrders,
  requireCatalogSite,
  type OwnCompanyOrder,
} from "../../../../../modules/catalog/server";
import { formatDay, formatIban, parisDay } from "../../../../../modules/commerce";
import {
  findInvoicesOfOrder,
  findTransferInstructions,
  INVOICE_KIND_LABELS,
  type InvoiceLink,
  type TransferInstructions,
} from "../../../../../modules/commerce/server";
import { ACCOUNT_PATHS, currentUser, findTenantId } from "../../../../../modules/core/server";
import { ACCOUNT_ROBOTS, AccountShell } from "../../account-shell";

// Personal: rendered per request, for the logged-in account only.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Ma commande", robots: ACCOUNT_ROBOTS };

type Props = Readonly<{
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

/** One order of the person's company (Task 7.1): its state, and what can still be done. Somebody else's answers 404. */
export default async function CompanyOrderPage({ params, searchParams }: Props) {
  const tenant = await requireCatalogSite();
  const payload = await getPayloadClient();
  const user = await currentUser(payload);
  if (user === null) {
    redirect(ACCOUNT_PATHS.login);
  }
  const { id } = await params;
  const [order] = /^[1-9]\d{0,8}$/.test(id)
    ? await findOwnCompanyOrders(
        payload,
        { tenant, tenantId: await findTenantId(tenant) },
        user,
        Number(id),
      )
    : [];
  if (order === undefined) {
    notFound();
  }
  const invoices = await findInvoicesOfOrder(payload, user, order.reference);
  const isAwaitedTransfer = order.status === "pending_payment" && order.transfer !== null;
  const instructions = isAwaitedTransfer
    ? await findTransferInstructions(payload, user, order.reference)
    : null;
  // Only the webhook confirms a payment: this address, which anybody can type, just chooses the wording.
  const cameBack = (await searchParams)[PAYMENT_PARAM];

  return (
    <AccountShell tenant={tenant} title={`Commande ${String(order.id)}`}>
      <div>
        <Badge>{COMPANY_ORDER_STATUS_LABELS[order.status]}</Badge>
      </div>
      <OrderState
        order={order}
        cameBack={typeof cameBack === "string" ? cameBack : ""}
        instructions={instructions}
      />
      <Invoices order={order} invoices={invoices} />
      <Summary order={order} />
      <Text>
        <Link href={COMPANY_ORDERS_PATH}>Voir toutes mes commandes</Link>
      </Text>
    </AccountShell>
  );
}

function OrderState({
  order,
  cameBack,
  instructions,
}: Readonly<{
  order: OwnCompanyOrder;
  cameBack: string;
  instructions: TransferInstructions | null;
}>) {
  switch (order.status) {
    case "pending_payment":
      return order.transfer !== null ? (
        <AwaitedTransfer
          order={order}
          days={order.transfer}
          alreadyThere={cameBack === "deja"}
          instructions={instructions}
        />
      ) : (
        <PendingPayment order={order} cameBack={cameBack} />
      );
    case "confirmed":
      return (
        <Alert tone="success" title="Vos places sont confirmées">
          Nous avons bien reçu votre paiement. Prévenez les personnes inscrites de la date et du
          lieu : nous ne le faisons pas.
        </Alert>
      );
    case "to_refund":
      return (
        // PLACEHOLDER — how and when to refund is for the PO to decide.
        <Alert tone="warning" title="Votre paiement doit vous être remboursé">
          {order.session?.cancelled === true
            ? "La session est annulée par l’académie."
            : "Votre paiement est arrivé quand les places n’étaient plus réservées : aucune place n’est confirmée."}{" "}
          L’académie doit vous rembourser {formatEuros(order.totalCents)} : contactez-la si vous
          n’avez pas de nouvelles.
        </Alert>
      );
    case "cancelled":
      return (
        <Alert tone="info">
          {order.session?.cancelled === true
            ? "La session est annulée par l’académie. Rien ne vous est demandé."
            : "Cette commande est annulée et ses places sont libérées. Rien ne vous est demandé."}
          {order.transfer !== null &&
            " Si votre virement est déjà parti, contactez l’académie en indiquant la référence ci-dessous."}
        </Alert>
      );
  }
}

/** An order by transfer (Task 7.3): how much, to which account, with which reference, and by when. */
function AwaitedTransfer({
  order,
  days,
  alreadyThere,
  instructions,
}: Readonly<{
  order: OwnCompanyOrder;
  days: NonNullable<OwnCompanyOrder["transfer"]>;
  alreadyThere: boolean;
  instructions: TransferInstructions | null;
}>) {
  const isLate = parisDay(new Date()) > days.dueOn;
  return (
    <Stack gap="4">
      <Alert
        tone={isLate ? "warning" : "info"}
        title={
          alreadyThere
            ? "Vous avez déjà une commande à payer pour cette session"
            : isLate
              ? "Virement en retard"
              : "Virement attendu"
        }
      >
        {isLate ? "Votre virement était attendu" : "Faites votre virement"} au plus tard le{" "}
        {formatDay(days.dueOn)}. Vos places sont gardées jusqu’au {formatDay(days.heldUntil)} : sans
        paiement reçu à cette date, la commande est annulée. Si le virement est déjà parti, vous
        n’avez rien à faire : nous confirmons les places quand il est arrivé.
      </Alert>
      <Stack as="section" gap="4">
        <Heading level={2}>Où envoyer votre virement</Heading>
        {instructions === null ? (
          <Text>
            Votre facture est en préparation. Elle arrive par e-mail d’ici quelques minutes, avec
            nos coordonnées bancaires. Rechargez cette page pour les voir ici.
          </Text>
        ) : (
          <dl className="flex flex-col gap-4">
            <Fact term="Montant">{formatEuros(order.totalCents)}</Fact>
            <Fact term="Titulaire du compte">{instructions.bank.holder}</Fact>
            <Fact term="IBAN">{formatIban(instructions.bank.iban)}</Fact>
            <Fact term="BIC">{instructions.bank.bic}</Fact>
            <Fact term="Référence à indiquer">{instructions.invoiceNumber}</Fact>
          </dl>
        )}
      </Stack>
      <CompanyOrderButton kind="cancel" orderId={order.id} />
    </Stack>
  );
}

function PendingPayment({
  order,
  cameBack,
}: Readonly<{ order: OwnCompanyOrder; cameBack: string }>) {
  if (cameBack === "termine") {
    return (
      <Alert tone="info" title="Confirmation en cours">
        Nous attendons la confirmation de votre paiement, en général moins d’une minute. Rechargez
        cette page pour voir le résultat. Ne payez pas une seconde fois.
      </Alert>
    );
  }
  if (order.payableUntil === null || order.payableUntil <= new Date()) {
    return (
      <Alert tone="info" title="Délai de paiement dépassé">
        Cette commande ne peut plus être payée. Si vous l’avez payée, sa confirmation est en route :
        rechargez cette page dans quelques minutes. Sinon, vous pourrez en faire une nouvelle quand
        celle-ci sera annulée.
        <CompanyOrderButton kind="cancel" orderId={order.id} />
      </Alert>
    );
  }
  return (
    <Stack gap="4">
      <Alert
        tone={cameBack === "indisponible" ? "warning" : "info"}
        title={
          cameBack === "indisponible"
            ? "La page de paiement ne s’est pas ouverte"
            : cameBack === "deja"
              ? "Vous avez déjà une commande à payer pour cette session"
              : "Commande à payer"
        }
      >
        Vos places sont gardées. Payez avant le {formatMoment(order.payableUntil)} (heure de Paris),
        ou annulez la commande pour les libérer.
      </Alert>
      <Stack direction="row" gap="4" wrap>
        <CompanyOrderButton kind="pay" orderId={order.id} />
        <CompanyOrderButton kind="cancel" orderId={order.id} />
      </Stack>
    </Stack>
  );
}

function Invoices({
  order,
  invoices,
}: Readonly<{ order: OwnCompanyOrder; invoices: readonly InvoiceLink[] }>) {
  if (invoices.length === 0) {
    return order.status === "confirmed" ? (
      <Text>Votre facture arrive par e-mail d’ici quelques minutes. Elle sera aussi ici.</Text>
    ) : null;
  }
  return (
    <Stack as="section" gap="4">
      <Heading level={2}>{invoices.length === 1 ? "Facture" : "Facture et avoir"}</Heading>
      <ul className="flex flex-col gap-2">
        {invoices.map(({ id, kind, number }) => (
          <li key={id}>
            <Link href={companyInvoiceHref(id)}>
              {INVOICE_KIND_LABELS[kind]} n° {number} (PDF)
            </Link>
          </li>
        ))}
      </ul>
    </Stack>
  );
}

function Summary({ order }: Readonly<{ order: OwnCompanyOrder }>) {
  const { session, participants } = order;
  return (
    <Stack as="section" gap="4">
      <Heading level={2}>Détail</Heading>
      <dl className="flex flex-col gap-4">
        <Fact term="Formation">{order.trainingTitle}</Fact>
        {session !== null && (
          <Fact term="Session">
            {formatSessionDates(session.startsAt, session.endsAt)}. Lieu : {session.location}
          </Fact>
        )}
        <Fact term="Total">
          {order.seats} × {formatEuros(order.unitPriceCents)} = {formatEuros(order.totalCents)} (
          {order.vatNote})
        </Fact>
        {order.reduction !== null && (
          <Fact term="Réduction">
            {order.reduction.label}
            {order.reduction.code !== null && ` (code ${order.reduction.code})`} : −
            {formatEuros(order.reduction.unitCents)} par personne, déjà déduits du total
          </Fact>
        )}
        <Fact term="Moyen de paiement">{PAYMENT_METHOD_LABELS[order.paymentMethod]}</Fact>
        {order.purchaseOrderNumber !== null && (
          <Fact term="Votre bon de commande">{order.purchaseOrderNumber}</Fact>
        )}
        {order.paidAt !== null && (
          <Fact term="Payée le">
            {/* A transfer has a day, not a time. */}
            {order.transfer !== null
              ? formatDay(parisDay(order.paidAt))
              : formatMoment(order.paidAt)}
          </Fact>
        )}
        {order.companyName !== null && (
          <Fact term="Entreprise">
            {order.companyName}, SIREN {order.siren}
          </Fact>
        )}
        {order.billingAddress !== null && (
          <Fact term="Adresse de facturation">
            <span className="whitespace-pre-line">{order.billingAddress}</span>
          </Fact>
        )}
        {order.contactName !== null && <Fact term="Contact">{order.contactName}</Fact>}
        {participants.length > 0 && (
          <Fact term="Personnes à inscrire">
            <ul className="list-disc pl-5">
              {participants.map(({ name, email }) => (
                <li key={email}>
                  {name} ({email})
                </li>
              ))}
            </ul>
          </Fact>
        )}
        <Fact term="Référence">{order.reference}</Fact>
      </dl>
    </Stack>
  );
}

function Fact({ term, children }: Readonly<{ term: string; children: ReactNode }>) {
  return (
    <div>
      <dt className="text-sm text-text-muted">{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}
