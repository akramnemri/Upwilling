"use client";

import { Field, Input, Textarea } from "@upwilling/design-system/react";

import { TURNSTILE_ACTIONS } from "../../core/anti-bot/constants";
import { sendContactAction } from "../server/actions";
import { fieldId, PublicForm, REQUIRED } from "./public-form";

/** Contact form of both sites (Task 5.4). */
export function ContactForm({ turnstileSiteKey }: Readonly<{ turnstileSiteKey: string }>) {
  return (
    <PublicForm
      action={sendContactAction}
      turnstile={{ siteKey: turnstileSiteKey, action: TURNSTILE_ACTIONS.contact }}
      fieldLabels={[
        ["name", "Nom"],
        ["email", "Adresse e-mail"],
        ["subject", "Objet"],
        ["message", "Message"],
      ]}
      submitLabel="Envoyer le message"
      sentTitle="Message envoyé"
      sentMessage="Merci, nous avons bien reçu votre message. Nous vous répondrons par e-mail."
    >
      {(values, errors) => (
        <>
          <Field
            id={fieldId("subject")}
            label="Objet"
            required
            requiredLabel={REQUIRED}
            error={errors.subject}
            className="w-full"
          >
            {(control) => <Input name="subject" defaultValue={values.subject} {...control} />}
          </Field>
          <Field
            id={fieldId("message")}
            label="Message"
            required
            requiredLabel={REQUIRED}
            error={errors.message}
            className="w-full"
          >
            {(control) => (
              <Textarea name="message" rows={8} defaultValue={values.message} {...control} />
            )}
          </Field>
        </>
      )}
    </PublicForm>
  );
}
