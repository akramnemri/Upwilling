"use client";

import { Field, Input, Select, Textarea } from "@upwilling/design-system/react";

import { TURNSTILE_ACTIONS } from "../../core/anti-bot/constants";
import { sendInCompanyRequestAction } from "../server/actions";
import { fieldId, PublicForm, REQUIRED } from "./public-form";

interface InCompanyRequestFormProps {
  turnstileSiteKey: string;
  trainings: readonly { slug: string; title: string }[];
  /** Address of the training the visitor comes from, empty for none. */
  selected: string;
}

/** A company asks for a training for its own staff (Task 6.3, AC-07); academy only. */
export function InCompanyRequestForm({
  turnstileSiteKey,
  trainings,
  selected,
}: Readonly<InCompanyRequestFormProps>) {
  return (
    <PublicForm
      action={sendInCompanyRequestAction}
      turnstile={{ siteKey: turnstileSiteKey, action: TURNSTILE_ACTIONS.inCompanyRequest }}
      fieldLabels={[
        ["name", "Nom"],
        ["email", "Adresse e-mail"],
        ["phone", "Téléphone"],
        ["company", "Entreprise"],
        ["training", "Formation souhaitée"],
        ["participants", "Nombre de personnes à former"],
        ["message", "Votre besoin"],
      ]}
      submitLabel="Envoyer la demande"
      sentTitle="Demande envoyée"
      sentMessage="Merci, nous avons bien reçu votre demande. Nous vous répondrons par e-mail."
      initialValues={{ training: selected }}
    >
      {(values, errors) => (
        <>
          <Field
            id={fieldId("phone")}
            label="Téléphone"
            help="Facultatif, si vous préférez être appelé."
            error={errors.phone}
            className="w-full"
          >
            {(control) => (
              <Input
                name="phone"
                type="tel"
                autoComplete="tel"
                defaultValue={values.phone}
                {...control}
              />
            )}
          </Field>
          <Field
            id={fieldId("company")}
            label="Entreprise"
            required
            requiredLabel={REQUIRED}
            error={errors.company}
            className="w-full"
          >
            {(control) => (
              <Input
                name="company"
                autoComplete="organization"
                defaultValue={values.company}
                {...control}
              />
            )}
          </Field>
          <Field
            id={fieldId("training")}
            label="Formation souhaitée"
            error={errors.training}
            className="w-full"
          >
            {(control) => (
              // The key: React resets the form after each answer, and a list falls back to its first render's choice.
              <Select
                key={values.training}
                name="training"
                defaultValue={values.training}
                {...control}
              >
                <option value="">Autre besoin, ou je ne sais pas encore</option>
                {trainings.map(({ slug, title }) => (
                  <option key={slug} value={slug}>
                    {title}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            id={fieldId("participants")}
            label="Nombre de personnes à former"
            required
            requiredLabel={REQUIRED}
            help="Une estimation suffit."
            error={errors.participants}
            className="w-full"
          >
            {(control) => (
              <Input
                name="participants"
                inputMode="numeric"
                defaultValue={values.participants}
                {...control}
              />
            )}
          </Field>
          <Field
            id={fieldId("message")}
            label="Votre besoin"
            required
            requiredLabel={REQUIRED}
            help="Par exemple : objectifs, période, lieu ou formation à distance."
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
