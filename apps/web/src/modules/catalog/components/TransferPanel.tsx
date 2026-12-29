"use client"; // Buttons and typed values, in Payload's admin.

import { Button, useConfig, useDocumentInfo, useFormFields } from "@payloadcms/ui";
import { useRouter } from "next/navigation";
import { useId, useState, type KeyboardEvent } from "react";

import { formatEuros } from "../price";

// Payload's variables, so that light and dark both work: the site's own style sheet is not loaded here.
const FIELD = { marginBottom: "var(--base)" } as const;
const LABEL = { display: "block", marginBottom: "0.25rem" } as const;
const INPUT = {
  width: "100%",
  padding: "0.5rem 0.75rem",
  border: "1px solid var(--theme-elevation-500)",
  borderRadius: "var(--style-radius-s)",
  background: "var(--theme-input-bg)",
  color: "var(--theme-elevation-800)",
} as const;

type Answer = { ok: boolean; message: string };

/**
 * On an order by transfer (admin, Task 7.3): a manager says the money arrived, or ends the order. The amount and the date are typed
 * from the bank statement, never filled in: that is the check. The server decides everything (company-transfer-endpoints.ts).
 */
export function TransferPanel() {
  const fieldId = useId();
  const router = useRouter();
  const { id } = useDocumentInfo();
  const { config } = useConfig();
  const status = useFormFields(([fields]) => fields.status?.value);
  const totalCents = useFormFields(([fields]) => fields.totalCents?.value);
  const [amount, setAmount] = useState("");
  const [receivedOn, setReceivedOn] = useState("");
  const [sending, setSending] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);

  if (id === undefined) {
    return null;
  }
  // A cancelled order too: money that arrives late must be recorded, to be given back.
  const isDone = answer?.ok === true;
  const mayRecord = !isDone && (status === "pending_payment" || status === "cancelled");

  const send = async (action: string, body: object) => {
    setSending(true);
    setAnswer(null);
    try {
      const response = await fetch(`${config.routes.api}/company-orders/${String(id)}/${action}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const { message } = (await response.json()) as { message?: string };
      setAnswer({ ok: response.ok, message: message ?? "Réponse inattendue. Rechargez la page." });
      if (response.ok) {
        router.refresh();
      }
    } catch {
      setAnswer({
        ok: false,
        message: "Pas de réponse. Rechargez la page pour voir l’état de la commande.",
      });
    }
    setSending(false);
  };
  // These fields are inside the document's own form: Enter must not submit it.
  const ignoreEnter = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
    }
  };

  return (
    <section
      aria-labelledby={`${fieldId}-title`}
      style={{ marginBottom: "var(--base)", maxWidth: "40rem" }}
    >
      <h3 id={`${fieldId}-title`}>Virement</h3>
      {answer !== null && (
        <p role={answer.ok ? "status" : "alert"}>
          <strong>{answer.message}</strong>
        </p>
      )}
      {mayRecord && (
        <>
          <p>
            {status === "cancelled"
              ? "Cette commande est annulée. Si son virement arrive quand même, enregistrez-le : elle passera « À rembourser »."
              : `Quand ${typeof totalCents === "number" ? formatEuros(totalCents) : "le montant"} est sur le compte bancaire, recopiez le montant et la date du relevé. Cela confirme les places et ne peut pas être défait.`}
          </p>
          <div style={FIELD}>
            <label style={LABEL} htmlFor={`${fieldId}-amount`}>
              Montant reçu, en euros
            </label>
            <input
              id={`${fieldId}-amount`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              style={INPUT}
              onKeyDown={ignoreEnter}
              onChange={(event) => {
                setAmount(event.target.value);
              }}
            />
          </div>
          <div style={FIELD}>
            <label style={LABEL} htmlFor={`${fieldId}-day`}>
              Reçu le
            </label>
            <input
              id={`${fieldId}-day`}
              type="date"
              value={receivedOn}
              style={INPUT}
              onKeyDown={ignoreEnter}
              onChange={(event) => {
                setReceivedOn(event.target.value);
              }}
            />
          </div>
          <Button
            type="button"
            disabled={sending || amount.trim() === "" || receivedOn === ""}
            onClick={() => void send("transfer-received", { amount, receivedOn })}
          >
            Enregistrer le virement reçu
          </Button>
        </>
      )}
      {!isDone && status === "pending_payment" && (
        <Button
          type="button"
          buttonStyle="secondary"
          disabled={sending}
          onClick={() => {
            if (window.confirm("Annuler cette commande et libérer ses places ?")) {
              void send("cancel-transfer", {});
            }
          }}
        >
          Annuler la commande
        </Button>
      )}
    </section>
  );
}
