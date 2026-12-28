"use client";

import {
  Checkbox,
  Field,
  Fieldset,
  Input,
  RadioGroup,
  Stack,
  Textarea,
} from "@upwilling/design-system/react";

import { TURNSTILE_ACTIONS } from "../../core/anti-bot/constants";
import { VOLUNTEER_AVAILABILITY_OPTIONS, VOLUNTEER_INTEREST_OPTIONS } from "../definitions";
import { sendVolunteerAction } from "../server/actions";
import { fieldId, PublicForm, REQUIRED } from "./public-form";

/** Volunteer application of Career Boost (CB-07, Task 5.4). No CV upload: PO decision pending. */
export function VolunteerForm({ turnstileSiteKey }: Readonly<{ turnstileSiteKey: string }>) {
  return (
    <PublicForm
      action={sendVolunteerAction}
      turnstile={{ siteKey: turnstileSiteKey, action: TURNSTILE_ACTIONS.volunteer }}
      fieldLabels={[
        ["name", "Nom"],
        ["email", "Adresse e-mail"],
        ["phone", "Téléphone"],
        ["interests", "Domaines"],
        ["availability", "Disponibilité"],
        ["message", "Motivation"],
      ]}
      submitLabel="Envoyer ma candidature"
      sentTitle="Candidature envoyée"
      sentMessage="Merci pour votre engagement. L’équipe vous répondra par e-mail."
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
          {/* Focusable by script only: where the error summary's link lands. */}
          <div id={fieldId("interests")} tabIndex={-1} className="focus-visible:outline-hidden">
            <Fieldset
              legend="Dans quels domaines aimeriez-vous aider ?"
              requiredLabel={REQUIRED}
              help="Plusieurs choix possibles."
              error={errors.interests}
            >
              <Stack gap="3">
                {VOLUNTEER_INTEREST_OPTIONS.map(({ value, label }) => (
                  <Checkbox
                    key={value}
                    name="interests"
                    value={value}
                    label={label}
                    defaultChecked={values.interests.includes(value)}
                  />
                ))}
              </Stack>
            </Fieldset>
          </div>
          <div id={fieldId("availability")} tabIndex={-1} className="focus-visible:outline-hidden">
            <RadioGroup
              legend="Quelle est votre disponibilité ?"
              name="availability"
              options={VOLUNTEER_AVAILABILITY_OPTIONS}
              defaultValue={values.availability}
              required
              requiredLabel={REQUIRED}
              error={errors.availability}
            />
          </div>
          <Field
            id={fieldId("message")}
            label="Pourquoi souhaitez-vous nous rejoindre ?"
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
