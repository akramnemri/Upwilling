import { z } from "zod";

import { MAX_PARTICIPANTS, VOLUNTEER_AVAILABILITIES, VOLUNTEER_INTERESTS } from "./definitions";

/**
 * Server-side validation of the public forms (Task 5.4). The browser forms do not validate by themselves
 * (`noValidate`): every message a visitor reads comes from here, in French.
 */

const MAX_NAME = 100;
const MAX_EMAIL = 254;
const MAX_SUBJECT = 150;
const MAX_COMPANY = 150;
const MIN_MESSAGE = 10;
const MAX_MESSAGE = 5000;

// Control characters have no place in these fields, and PostgreSQL refuses the null character.
const CONTROL = /\p{Cc}+/gu;
const CONTROL_EXCEPT_LINES = /[^\P{Cc}\n\t]+/gu;

const oneLine = (value: string): string => value.replace(CONTROL, " ").trim();
const manyLines = (value: string): string =>
  value.replace(/\r\n?/g, "\n").replace(CONTROL_EXCEPT_LINES, "").trim();

const line = (empty: string, max: number) =>
  z
    .string()
    .transform(oneLine)
    .pipe(z.string().min(1, empty).max(max, `${max} caractères au maximum.`));

const name = line("Indiquez votre nom.", MAX_NAME);

/** Lower case, so one person's messages are found again whatever way the address was typed. */
export const normalizeEmail = (value: string): string => value.trim().toLowerCase();

const email = z
  .string()
  .transform(normalizeEmail)
  .pipe(
    z
      .email("Saisissez une adresse e-mail valide, par exemple nom@exemple.fr.")
      .max(MAX_EMAIL, `${MAX_EMAIL} caractères au maximum.`),
  );

const message = (empty: string) =>
  z
    .string()
    .transform(manyLines)
    .pipe(
      z
        .string()
        .min(1, empty)
        .min(MIN_MESSAGE, `Écrivez au moins ${MIN_MESSAGE} caractères.`)
        .max(MAX_MESSAGE, `${MAX_MESSAGE} caractères au maximum.`),
    );

/** Optional: an empty field becomes null. */
const phone = z
  .string()
  .transform(oneLine)
  .pipe(
    z
      .string()
      .regex(
        /^(\+?[0-9 ().-]{6,20})?$/,
        "Saisissez un numéro de téléphone valide, ou laissez ce champ vide.",
      ),
  )
  .transform((value) => (value === "" ? null : value));

export const contactSchema = z.object({
  kind: z.literal("contact"),
  name,
  email,
  subject: line("Indiquez l’objet de votre message.", MAX_SUBJECT),
  message: message("Écrivez votre message."),
});

export const volunteerSchema = z.object({
  kind: z.literal("volunteer"),
  name,
  email,
  phone,
  interests: z
    .array(z.enum(VOLUNTEER_INTERESTS, "Choisissez parmi les domaines proposés."))
    .min(1, "Choisissez au moins un domaine.")
    .transform((values) => VOLUNTEER_INTERESTS.filter((interest) => values.includes(interest))),
  availability: z.enum(VOLUNTEER_AVAILABILITIES, "Indiquez votre disponibilité."),
  message: message("Dites-nous pourquoi vous souhaitez nous rejoindre."),
});

const PARTICIPANTS = `Indiquez un nombre de personnes, de 1 à ${MAX_PARTICIPANTS}.`;

export const inCompanyRequestSchema = z.object({
  kind: z.literal("inCompanyRequest"),
  name,
  email,
  phone,
  company: line("Indiquez le nom de votre entreprise.", MAX_COMPANY),
  participants: z
    .string()
    .trim()
    .regex(/^\d{1,4}$/, PARTICIPANTS)
    .transform(Number)
    .pipe(z.number().min(1, PARTICIPANTS).max(MAX_PARTICIPANTS, PARTICIPANTS)),
  message: message("Décrivez votre besoin."),
});

export type ContactSubmission = z.infer<typeof contactSchema>;
export type VolunteerSubmission = z.infer<typeof volunteerSchema>;
/** The form names the training by its address; the server action turns it into the id of a published training. */
export type InCompanyRequestSubmission = z.infer<typeof inCompanyRequestSchema> & {
  training: number | null;
};
export type Submission = ContactSubmission | VolunteerSubmission | InCompanyRequestSubmission;

export type FieldName =
  | "name"
  | "email"
  | "phone"
  | "subject"
  | "interests"
  | "availability"
  | "company"
  | "participants"
  | "training"
  | "message";
export type FieldErrors = Partial<Record<FieldName, string>>;

export type ParsedForm<T> = { ok: true; data: T } | { ok: false; errors: FieldErrors };

/** Validates one form; on refusal, the first problem of each field. */
export function parseSubmission<T>(schema: z.ZodType<T>, input: unknown): ParsedForm<T> {
  const result = schema.safeParse(input);
  if (result.success) {
    return { ok: true, data: result.data };
  }
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as FieldName;
    errors[field] ??= issue.message;
  }
  return { ok: false, errors };
}
