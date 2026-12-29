"use client";

import {
  Alert,
  Button,
  Checkbox,
  Field,
  Fieldset,
  Input,
  RadioGroup,
  Stack,
  SubmitButton,
  Text,
  Textarea,
} from "@upwilling/design-system/react";
import { useActionState, useEffect, useRef, useState } from "react";

import { formatDay } from "../../commerce";
import { companyPrice, type CompanyPricing } from "../company-orders/amounts";
import {
  MAX_SEATS_PER_ORDER,
  PAYMENT_PAGE_MINUTES,
  PRICE_INTENT,
  UNPAID_ORDER_RETENTION_DAYS,
  type AskedPayment,
  type AskedReductions,
  type CompanyOrderErrors,
  type CompanyOrderField,
  type CompanyOrderValues,
} from "../company-orders/definitions";
import { MAX_PURCHASE_ORDER_NUMBER, type TransferSchedule } from "../company-orders/transfer";
import { formatEuros } from "../price";
import { startCompanyOrderAction, type CompanyOrderState } from "../server/company-order-actions";

const REQUIRED = "(obligatoire)";
const EMPTY: Omit<CompanyOrderValues, "participants"> = {
  companyName: "",
  siren: "",
  billingAddress: "",
  contactName: "",
  onBehalfOfCompany: false,
};
const NOTHING_ASKED: AskedReductions = { promoCode: "", member: false };
const BY_CARD: AskedPayment = { method: "card", purchaseOrderNumber: "" };
const FIELD_LABELS: Readonly<Record<string, string>> = {
  companyName: "Raison sociale",
  siren: "Numéro SIREN",
  billingAddress: "Adresse de facturation",
  contactName: "Votre nom et prénom",
  participants: "Personnes à inscrire",
  onBehalfOfCompany: "Commande pour une entreprise",
  promoCode: "Code promo",
  member: "Tarif membre",
  purchaseOrderNumber: "Votre numéro de bon de commande",
};
const fieldId = (name: CompanyOrderField): string => `commande-${name.replaceAll(".", "-")}`;

/** « Personne 2, e-mail » for `participants.1.email`. */
function labelOfField(name: CompanyOrderField): string {
  const [, index, part] = name.split(".");
  return index === undefined
    ? (FIELD_LABELS[name] ?? name)
    : `Personne ${String(Number(index) + 1)}, ${part === "email" ? "adresse e-mail" : "nom"}`;
}

type Row = { key: number; name: string; email: string };

/**
 * Company, participants, then Stripe's payment page (Task 7.1), or the order's page for a transfer (Task 7.3). The total
 * shown here is information: the server computes its own, and refuses the order if they differ. A code or the member rate
 * counts once the server has accepted it (Task 7.2). Every message comes from the server. After a refusal the focus moves to
 * it.
 */
export function CompanyOrderForm({
  sessionId,
  pricing: firstPricing,
  seatsLeft,
  transfer,
}: Readonly<{
  sessionId: number;
  pricing: CompanyPricing;
  seatsLeft: number;
  /** The days of a transfer ordered today; null when only a card is accepted. */
  transfer: TransferSchedule | null;
}>) {
  const [state, formAction] = useActionState<CompanyOrderState, FormData>(startCompanyOrderAction, {
    status: "idle",
  });
  const [rows, setRows] = useState<readonly Row[]>([{ key: 0, name: "", email: "" }]);
  const [byTransfer, setByTransfer] = useState(false);
  /** The answer whose messages about participants no longer match the lines, once one was removed. */
  const [outdated, setOutdated] = useState<CompanyOrderState | null>(null);
  const answer = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLDivElement>(null);
  /** Line to move to once drawn. */
  const added = useRef<number | null>(null);

  useEffect(() => {
    if (state.status === "error") {
      answer.current?.focus();
    }
  }, [state]);
  useEffect(() => {
    if (added.current !== null) {
      document.getElementById(fieldId(`participants.${added.current}.name`))?.focus();
      added.current = null;
    }
  }, [rows]);

  const values = state.status === "idle" ? EMPTY : state.values;
  const asked = state.status === "idle" ? NOTHING_ASKED : state.asked;
  const payment = state.status === "idle" ? BY_CARD : state.payment;
  const pricing = (state.status === "idle" ? null : state.pricing) ?? firstPricing;
  const price = companyPrice(pricing, rows.length);
  const errors: CompanyOrderErrors =
    state.status !== "error"
      ? {}
      : outdated === state
        ? Object.fromEntries(
            Object.entries(state.errors).filter(([name]) => !name.startsWith("participants.")),
          )
        : state.errors;
  const toCorrect = Object.entries(errors) as [CompanyOrderField, string][];
  const most = Math.min(MAX_SEATS_PER_ORDER, seatsLeft);

  const edit = (key: number, change: Partial<Row>) => {
    setRows(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  };
  const add = () => {
    added.current = rows.length;
    setRows([...rows, { key: Math.max(...rows.map(({ key }) => key)) + 1, name: "", email: "" }]);
  };
  const remove = (key: number) => {
    setRows(rows.filter((row) => row.key !== key));
    setOutdated(state);
    // The button that had the focus is gone.
    addButton.current?.focus();
  };

  return (
    <form action={formAction} noValidate>
      <input type="hidden" name="session" value={sessionId} />
      <input type="hidden" name="unitPriceCents" value={price.unitPriceCents} />
      <Stack gap="6" align="start">
        {state.status === "error" && (
          <div ref={answer} tabIndex={-1} className="w-full focus-visible:outline-hidden">
            <Alert
              tone="danger"
              title={
                toCorrect.length > 0 ? "Votre commande n’a pas commencé : à corriger" : undefined
              }
              titleLevel={2}
            >
              {state.message}
              {toCorrect.length > 0 && (
                <ul className="list-disc pl-5">
                  {toCorrect.map(([name, message]) => (
                    <li key={name}>
                      <a
                        href={`#${fieldId(name)}`}
                        className="rounded-sm underline focus-visible:focus-ring"
                      >
                        {labelOfField(name)}
                      </a>{" "}
                      : {message}
                    </li>
                  ))}
                </ul>
              )}
            </Alert>
          </div>
        )}
        <Field
          id={fieldId("companyName")}
          label={FIELD_LABELS.companyName}
          required
          requiredLabel={REQUIRED}
          error={errors.companyName}
          className="w-full"
        >
          {(control) => (
            <Input
              name="companyName"
              autoComplete="organization"
              defaultValue={values.companyName}
              {...control}
            />
          )}
        </Field>
        <Field
          id={fieldId("siren")}
          label={FIELD_LABELS.siren}
          required
          requiredLabel={REQUIRED}
          help="9 chiffres. Il figurera sur votre facture."
          error={errors.siren}
          className="w-full"
        >
          {(control) => (
            <Input
              name="siren"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={values.siren}
              {...control}
            />
          )}
        </Field>
        <Field
          id={fieldId("billingAddress")}
          label={FIELD_LABELS.billingAddress}
          required
          requiredLabel={REQUIRED}
          help="Rue, code postal et ville."
          error={errors.billingAddress}
          className="w-full"
        >
          {(control) => (
            <Textarea
              name="billingAddress"
              rows={3}
              autoComplete="billing street-address"
              defaultValue={values.billingAddress}
              {...control}
            />
          )}
        </Field>
        <Field
          id={fieldId("contactName")}
          label={FIELD_LABELS.contactName}
          required
          requiredLabel={REQUIRED}
          help="Nous vous écrirons à l’adresse e-mail de votre compte."
          error={errors.contactName}
          className="w-full"
        >
          {(control) => (
            <Input
              name="contactName"
              autoComplete="name"
              defaultValue={values.contactName}
              {...control}
            />
          )}
        </Field>

        <div id={fieldId("participants")} className="w-full">
          <Fieldset
            legend={FIELD_LABELS.participants}
            requiredLabel={REQUIRED}
            help={`Une place par personne, ${String(most)} au maximum pour cette commande. Nous ne leur envoyons ni la date ni le lieu : prévenez-les vous-même. Si la formation comprend un cours en ligne, elles reçoivent un lien pour y accéder.`}
            error={errors.participants}
          >
            <ol className="flex flex-col gap-6">
              {rows.map(({ key, name, email }, index) => (
                <li key={key} className="flex flex-col gap-3">
                  <Field
                    id={fieldId(`participants.${index}.name`)}
                    label={`Personne ${String(index + 1)} : nom et prénom`}
                    error={errors[`participants.${index}.name`]}
                  >
                    {(control) => (
                      <Input
                        name="participantName"
                        autoComplete="off"
                        value={name}
                        onChange={(event) => {
                          edit(key, { name: event.target.value });
                        }}
                        {...control}
                      />
                    )}
                  </Field>
                  <Field
                    id={fieldId(`participants.${index}.email`)}
                    label={`Personne ${String(index + 1)} : adresse e-mail`}
                    error={errors[`participants.${index}.email`]}
                  >
                    {(control) => (
                      <Input
                        name="participantEmail"
                        type="email"
                        autoComplete="off"
                        value={email}
                        onChange={(event) => {
                          edit(key, { email: event.target.value });
                        }}
                        {...control}
                      />
                    )}
                  </Field>
                  {rows.length > 1 && (
                    <div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          remove(key);
                        }}
                      >
                        Retirer la personne {index + 1}
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </Fieldset>
          <div
            ref={addButton}
            tabIndex={-1}
            aria-label="Ajouter des personnes"
            role="group"
            className="mt-4 focus-visible:outline-hidden"
          >
            {rows.length < most ? (
              <Button variant="secondary" onClick={add}>
                Ajouter une personne
              </Button>
            ) : (
              <Text size="sm" tone="muted">
                Vous avez atteint le nombre maximal de places pour cette commande.
              </Text>
            )}
          </div>
        </div>

        <Checkbox
          id={fieldId("onBehalfOfCompany")}
          name="onBehalfOfCompany"
          defaultChecked={values.onBehalfOfCompany}
          error={errors.onBehalfOfCompany}
          label={`Je commande au nom de cette entreprise, qui paie la formation ${REQUIRED}`}
        />
        <div className="flex w-full flex-col items-start gap-4">
          <Field
            id={fieldId("promoCode")}
            label={FIELD_LABELS.promoCode}
            help="Facultatif. Une seule réduction s’applique par commande, la plus avantageuse."
            error={errors.promoCode}
            className="w-full"
          >
            {(control) => (
              <Input
                name="promoCode"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                defaultValue={asked.promoCode}
                {...control}
              />
            )}
          </Field>
          {pricing.memberPercent !== null && (
            <Checkbox
              id={fieldId("member")}
              name="member"
              defaultChecked={asked.member}
              error={errors.member}
              label={`Je suis membre de Career Boost : −${String(pricing.memberPercent)} %`}
              // PLACEHOLDER — to be validated by the PO and their legal adviser.
              help="[Texte provisoire, à valider par le PO] En cochant, vous demandez à l’académie de vérifier votre adhésion auprès de l’association, avec ce compte. L’académie verra que vous êtes membre."
            />
          )}
          <SubmitButton
            variant="secondary"
            size="sm"
            name="intent"
            value={PRICE_INTENT}
            pendingLabel="Calcul du prix"
          >
            Appliquer la réduction
          </SubmitButton>
        </div>
        {transfer !== null && (
          <div
            className="flex w-full flex-col gap-4"
            onChange={(event) => {
              if (event.target instanceof HTMLInputElement && event.target.type === "radio") {
                setByTransfer(event.target.value === "transfer");
              }
            }}
          >
            <RadioGroup
              legend="Moyen de paiement"
              name="paymentMethod"
              defaultValue={payment.method}
              options={[
                {
                  value: "card",
                  label: "Carte bancaire",
                  description: `Tout de suite, dans les ${String(PAYMENT_PAGE_MINUTES)} minutes. Vos places sont confirmées aussitôt.`,
                },
                {
                  value: "transfer",
                  label: "Virement bancaire",
                  description: `À payer au plus tard le ${formatDay(transfer.dueOn)}. Vos places sont gardées jusqu’au ${formatDay(transfer.heldUntil)}, et confirmées quand nous avons reçu le virement.`,
                },
              ]}
            />
            {byTransfer && (
              <Field
                id={fieldId("purchaseOrderNumber")}
                label={FIELD_LABELS.purchaseOrderNumber}
                help="Facultatif. Il figurera sur la facture."
                error={errors.purchaseOrderNumber}
                className="w-full"
              >
                {(control) => (
                  <Input
                    name="purchaseOrderNumber"
                    autoComplete="off"
                    maxLength={MAX_PURCHASE_ORDER_NUMBER}
                    defaultValue={payment.purchaseOrderNumber}
                    {...control}
                  />
                )}
              </Field>
            )}
          </div>
        )}
        <div className="w-full" aria-live="polite">
          {price.reduction !== null && (
            <Text>
              {price.reduction.label} : −{formatEuros(price.reduction.unitCents)} par personne, au
              lieu de {formatEuros(pricing.listUnitPriceCents)}.
            </Text>
          )}
          {pricing.code !== null && price.reduction?.kind !== "code" && (
            <Text size="sm">
              Votre code {pricing.code.code} n’est pas utilisé : cette autre réduction est au moins
              aussi avantageuse.
            </Text>
          )}
          <Text size="xl" weight="bold">
            Total : {formatEuros(price.totalCents)}
          </Text>
          <Text size="sm" tone="muted">
            {rows.length} × {formatEuros(price.unitPriceCents)}. {pricing.vatNote}.
          </Text>
        </div>
        {/* PLACEHOLDER — to be written and validated by the PO and their legal adviser. */}
        <Text size="sm" tone="muted">
          [Texte provisoire, à valider par le PO] Ces informations servent à inscrire les personnes
          indiquées et à établir votre facture. Si vous ne payez pas, elles sont effacées après{" "}
          {UNPAID_ORDER_RETENTION_DAYS} jours environ
          {transfer !== null &&
            ", sauf la facture d’un virement, que la loi nous oblige à conserver"}
          .{" "}
          {byTransfer
            ? "Par virement, vous recevez aussitôt une facture à payer, avec nos coordonnées bancaires."
            : `Vos places sont gardées pendant le paiement, à faire dans les ${String(PAYMENT_PAGE_MINUTES)} minutes, par carte, sur la page sécurisée de Stripe : nous ne voyons jamais votre carte.`}
        </Text>
        {byTransfer ? (
          <SubmitButton pendingLabel="Enregistrement de la commande">
            Commander et payer par virement
          </SubmitButton>
        ) : (
          <SubmitButton pendingLabel="Ouverture du paiement">Commander et payer</SubmitButton>
        )}
      </Stack>
    </form>
  );
}
