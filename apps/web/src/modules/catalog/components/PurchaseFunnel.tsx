import { DefaultTemplate } from "@payloadcms/next/templates";
import { Gutter } from "@payloadcms/ui";
import { notFound, redirect } from "next/navigation";
import type { AdminViewServerProps } from "payload";
import type { ReactNode } from "react";

import { formatMonth, reportMonths } from "../../analytics/server";
import { currentSiteFeatures } from "../../core/server";
import { CATALOG_SITE } from "../definitions";
import { PURCHASE_FUNNEL_PATH } from "../funnel/admin";
import {
  PAID_REDUCTIONS,
  REFUND_REASONS,
  type FunnelStep,
  type PaidReduction,
  type RefundReason,
} from "../funnel/report";
import {
  canReadPurchaseFunnel,
  findFunnelTrainings,
  findPurchaseFunnel,
  type FunnelTraining,
  type PurchaseFunnel as Figures,
} from "../services/purchase-funnel";

const STEP_LABELS: Readonly<Record<FunnelStep["key"], string>> = {
  formOpened: "1. Formulaire de commande ouvert",
  placed: "2. Commande passée",
  paymentOpened: "3. Page de paiement ouverte",
  paid: "4. Commande payée, places confirmées",
};
const UNPAID_REASONS = [
  ["given_up", "Annulée par l’acheteur"],
  ["expired", "Pas payée à temps"],
  ["session_cancelled", "Session annulée par l’académie"],
  ["seats_lost", "Payée trop tard : plus de places, à rembourser"],
] as const satisfies readonly (readonly [keyof Figures["unpaid"]["reasons"], string])[];
const REDUCTION_LABELS: Readonly<Record<PaidReduction, string>> = {
  none: "Sans réduction",
  code: "Code promo",
  member: "Tarif membre",
  group: "Tarif groupe",
};
const REFUND_LABELS: Readonly<Record<RefundReason, string>> = {
  seats_lost: "Payée trop tard : plus de places",
  paid_after_cancellation: "Payée après son annulation",
  session_cancelled: "Session annulée par l’académie après le paiement",
};
const ALL_TRAININGS = "toutes";

const number = (value: number): string => value.toLocaleString("fr-FR");
const orders = (count: number): string =>
  `${number(count)} ${count > 1 ? "commandes" : "commande"}`;

/**
 * The purchase funnel in the admin (Task 7.5; DA-02): the steps of the companies' orders in one month, and what is lost between
 * them. Read-only. Payload lets anyone open a custom page, so this one checks its reader itself.
 */
export async function PurchaseFunnel({
  initPageResult,
  params,
  searchParams,
}: AdminViewServerProps) {
  const { req, permissions, visibleEntities, locale } = initPageResult;
  const { payload, user, i18n } = req;
  if (!user) {
    redirect(`/admin/login?redirect=${encodeURIComponent(PURCHASE_FUNNEL_PATH)}`);
  }
  if (!(await canReadPurchaseFunnel(user))) {
    notFound();
  }
  const trainings = await findFunnelTrainings(payload);
  // Anything but a training and a month from the lists shows them all, and this month.
  const chosen = trainings.find(({ id }) => String(id) === searchParams?.formation) ?? null;
  const months = reportMonths(new Date());
  const month = months.find((value) => value === searchParams?.mois) ?? months[0] ?? "";
  const [figures, features] = await Promise.all([
    findPurchaseFunnel(payload, month, trainings, chosen),
    currentSiteFeatures(CATALOG_SITE),
  ]);

  return (
    <DefaultTemplate
      i18n={i18n}
      {...(locale === undefined ? {} : { locale })}
      {...(params === undefined ? {} : { params })}
      payload={payload}
      permissions={permissions}
      req={req}
      {...(searchParams === undefined ? {} : { searchParams })}
      user={user}
      visibleEntities={visibleEntities}
    >
      <Gutter>
        <h1>Parcours d’achat</h1>
        <p>
          Où les entreprises s’arrêtent quand elles commandent des places dans une session. Chaque
          commande est comptée dans le mois où elle a été passée, même si elle est payée ou annulée
          plus tard.
        </p>
        {!features.audienceMeasurement && (
          <p>
            <strong>
              La mesure est désactivée sur ce site : rien n’est compté en ce moment. Elle s’active
              dans « Réglages du site », « Interrupteurs », « Mesure d’audience ».
            </strong>
          </p>
        )}
        <form method="get" action={PURCHASE_FUNNEL_PATH}>
          <p>
            <label htmlFor="mois">Mois</label>{" "}
            <select id="mois" name="mois" defaultValue={month} key={month}>
              {months.map((value) => (
                <option key={value} value={value}>
                  {formatMonth(value)}
                </option>
              ))}
            </select>{" "}
            <label htmlFor="formation">Formation</label>{" "}
            <select
              id="formation"
              name="formation"
              defaultValue={chosen?.id ?? ALL_TRAININGS}
              key={chosen?.id ?? ALL_TRAININGS}
            >
              <option value={ALL_TRAININGS}>Toutes les formations</option>
              {trainings.map(({ id, title }) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>{" "}
            <button type="submit">Afficher</button>
          </p>
        </form>
        <h2>
          {chosen?.title ?? "Toutes les formations"}, {formatMonth(month)}
        </h2>
        <FunnelTables figures={figures} trainings={trainings} month={month} />
        <h3>Avant la commande</h3>
        <p>{pageViewsText(figures.pageViews, chosen !== null)}</p>
        <p>
          Ce chiffre vient de la « Mesure d’audience ». Il compte des pages vues, pas des personnes,
          et sans les visiteurs qui ont refusé la mesure : ne le comparez pas aux étapes ci-dessus.
        </p>
      </Gutter>
    </DefaultTemplate>
  );
}

function pageViewsText(views: number | null, oneTraining: boolean): string {
  const pages = oneTraining ? "La page de cette formation" : "Les pages des formations";
  const seen = oneTraining ? "a été vue" : "ont été vues";
  if (views === 0) {
    return `${pages} : aucune vue comptée ce mois-ci.`;
  }
  if (views === null) {
    return `${pages} ${seen} moins de 10 fois${oneTraining ? "" : " chacune"}.`;
  }
  return `${pages} ${seen} environ ${number(views)} fois${
    oneTraining ? "" : ", sans compter celles vues moins de 10 fois"
  }.`;
}

function FunnelTables({
  figures: { steps, transfers, unpaid, paid, refunds, byTraining },
  trainings,
  month,
}: Readonly<{ figures: Figures; trainings: readonly FunnelTraining[]; month: string }>) {
  const countOf = (key: FunnelStep["key"]) => steps.find((step) => step.key === key)?.count ?? 0;
  const placed = countOf("placed");
  const refundTotal = REFUND_REASONS.reduce((total, reason) => total + refunds[reason], 0);
  if (steps.every(({ count }) => count === 0) && refundTotal === 0) {
    return <p>Aucune commande n’a été comptée ce mois-ci.</p>;
  }
  const titleOf = (id: number) => trainings.find((training) => training.id === id)?.title;
  return (
    <>
      {placed > 0 && (
        <p>
          <strong>
            {orders(placed)} {placed > 1 ? "passées" : "passée"}, dont {number(countOf("paid"))}{" "}
            {countOf("paid") > 1 ? "payées" : "payée"}.
          </strong>
        </p>
      )}
      <Table
        title="Les étapes"
        headings={["Étape", "Nombre", "Perdues depuis l’étape d’avant"]}
        rows={steps.map(({ key, count, lost, lostPercent }) => ({
          key,
          cells: [
            STEP_LABELS[key],
            number(count),
            lost === null
              ? "Première étape"
              : `${number(lost)}${lostPercent === null ? "" : ` (${number(lostPercent)} %)`}`,
          ],
        }))}
      />
      <p>
        Un formulaire ouvert plusieurs fois le même jour, par la même personne et pour la même
        session, compte une seule fois.
      </p>
      {transfers > 0 && (
        <p>
          Parmi les commandes passées, {orders(transfers)} par virement : sans page de paiement,
          donc hors de l’étape 3. Un virement encore attendu n’est pas compté comme perdu.
        </p>
      )}
      {unpaid.total > 0 && (
        <Table
          title="Pourquoi des commandes n’ont pas été payées"
          headings={["Raison", "Commandes"]}
          rows={[
            ...UNPAID_REASONS.map(([reason, label]) => ({
              key: reason,
              cells: [label, number(unpaid.reasons[reason])],
            })),
            {
              key: "open",
              cells: ["Encore en attente de paiement, ou fin non comptée", number(unpaid.open)],
            },
          ]}
        />
      )}
      {countOf("paid") > 0 && (
        <Table
          title="Réductions des commandes payées"
          headings={["Réduction", "Commandes", "Places"]}
          rows={PAID_REDUCTIONS.map((reduction) => ({
            key: reduction,
            cells: [
              REDUCTION_LABELS[reduction],
              number(paid[reduction].orders),
              number(paid[reduction].seats),
            ],
          }))}
        />
      )}
      {refundTotal > 0 && (
        <Table
          title="Commandes à rembourser"
          headings={["Raison", "Commandes"]}
          rows={REFUND_REASONS.map((reason) => ({
            key: reason,
            cells: [REFUND_LABELS[reason], number(refunds[reason])],
          }))}
        />
      )}
      {byTraining.length > 0 && (
        <Table
          title="Par formation"
          headings={["Formation", "Formulaires ouverts", "Passées", "Payées", "Non payées"]}
          rows={byTraining.map((line) => {
            const title = titleOf(line.trainingId);
            return {
              key: String(line.trainingId),
              cells: [
                title === undefined ? (
                  "Formation supprimée"
                ) : (
                  <a
                    href={`${PURCHASE_FUNNEL_PATH}?mois=${month}&formation=${String(line.trainingId)}`}
                  >
                    {title}
                  </a>
                ),
                number(line.formOpened),
                number(line.placed),
                number(line.paid),
                number(line.unpaid),
              ],
            };
          })}
        />
      )}
    </>
  );
}

/** The first cell of a row names it, for screen readers too. */
function Table({
  title,
  headings,
  rows,
}: Readonly<{
  title: string;
  headings: readonly string[];
  rows: readonly { key: string; cells: readonly ReactNode[] }[];
}>) {
  return (
    <div className="table">
      <table>
        <caption style={{ textAlign: "start" }}>
          <h3>{title}</h3>
        </caption>
        <thead>
          <tr>
            {headings.map((heading) => (
              <th key={heading} scope="col">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, cells: [name, ...values] }) => (
            <tr key={key}>
              <th scope="row" style={{ textAlign: "start", fontWeight: "normal" }}>
                {name}
              </th>
              {values.map((value, index) => (
                <td key={headings[index + 1]}>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
