import { describe, expect, it } from "vitest";

import { inCompanyRequestHref } from "./definitions";
import { retentionLimit } from "./services/retention";
import {
  contactSchema,
  inCompanyRequestSchema,
  parseSubmission,
  volunteerSchema,
} from "./validation";

const contact = {
  kind: "contact",
  name: "Prénom Exemple",
  email: "personne@example.test",
  subject: "Une question",
  message: "Bonjour, ceci est un message de test.",
};

const volunteer = {
  kind: "volunteer",
  name: "Prénom Exemple",
  email: "personne@example.test",
  phone: "",
  interests: ["events"],
  availability: "monthly",
  message: "Bonjour, je souhaite aider l'association.",
};

const contactErrors = (changes: object) => {
  const result = parseSubmission(contactSchema, { ...contact, ...changes });
  return result.ok ? {} : result.errors;
};
const volunteerErrors = (changes: object) => {
  const result = parseSubmission(volunteerSchema, { ...volunteer, ...changes });
  return result.ok ? {} : result.errors;
};

describe("contact form", () => {
  it("tidies what was typed and drops anything the form does not ask", () => {
    const result = parseSubmission(contactSchema, {
      ...contact,
      name: "  Prénom\u0000 Exemple ",
      email: " Personne@Example.TEST ",
      message: "Première ligne\r\n\u0007Deuxième ligne  ",
      status: "done",
      tenant: 1,
      phone: "0102030405",
    });
    expect(result).toEqual({
      ok: true,
      data: {
        kind: "contact",
        name: "Prénom  Exemple",
        email: "personne@example.test",
        subject: "Une question",
        message: "Première ligne\nDeuxième ligne",
      },
    });
  });

  it("names every empty field at once, in French", () => {
    expect(contactErrors({ name: " ", email: "", subject: "", message: "\n" })).toEqual({
      name: "Indiquez votre nom.",
      email: "Saisissez une adresse e-mail valide, par exemple nom@exemple.fr.",
      subject: "Indiquez l’objet de votre message.",
      message: "Écrivez votre message.",
    });
  });

  it("refuses values that are too short or too long", () => {
    expect(contactErrors({ message: "Bonjour" }).message).toContain("au moins 10");
    expect(contactErrors({ message: "a".repeat(5001) }).message).toContain("5000");
    expect(contactErrors({ message: "a".repeat(5000) })).toEqual({});
    expect(contactErrors({ name: "a".repeat(101) }).name).toContain("100");
    expect(contactErrors({ subject: "a".repeat(151) }).subject).toContain("150");
    expect(contactErrors({ email: `${"a".repeat(250)}@example.test` })).toHaveProperty("email");
  });
});

describe("volunteer form", () => {
  it("accepts an application without a phone number, and keeps each interest once", () => {
    const result = parseSubmission(volunteerSchema, {
      ...volunteer,
      interests: ["other", "events", "events"],
    });
    expect(result).toMatchObject({
      ok: true,
      data: { phone: null, interests: ["events", "other"] },
    });
  });

  it("accepts usual phone formats and refuses the rest", () => {
    for (const phone of ["01 02 03 04 05", "+33 1 02 03 04 05", "01.02.03.04.05"]) {
      expect(volunteerErrors({ phone })).toEqual({});
    }
    for (const phone of ["123", "appelez-moi", "0".repeat(21)]) {
      expect(volunteerErrors({ phone }).phone).toContain("numéro de téléphone valide");
    }
  });

  it("requires an interest and an availability from the lists", () => {
    expect(volunteerErrors({ interests: [], availability: "" })).toEqual({
      interests: "Choisissez au moins un domaine.",
      availability: "Indiquez votre disponibilité.",
    });
    expect(volunteerErrors({ interests: ["hack"] }).interests).toContain("domaines proposés");
  });
});

describe("retention", () => {
  it("keeps messages 12 months", () => {
    expect(retentionLimit(new Date("2027-12-28T10:00:00.000Z")).toISOString()).toBe(
      "2026-12-28T10:00:00.000Z",
    );
  });
});

describe("company request form", () => {
  const request = {
    kind: "inCompanyRequest",
    name: "Prénom Exemple",
    email: "personne@example.test",
    phone: "",
    company: " Société\u0000Exemple ",
    participants: " 12 ",
    message: "Bonjour, nous aimerions former une équipe.",
  };

  it("reads the number of people and tidies the rest", () => {
    expect(parseSubmission(inCompanyRequestSchema, request)).toEqual({
      ok: true,
      data: { ...request, phone: null, company: "Société Exemple", participants: 12 },
    });
  });

  it("refuses a number of people that is missing, mistyped or out of range", () => {
    for (const participants of ["", "0", "501", "-3", "2,5", "1e2", "douze", "99999"]) {
      const result = parseSubmission(inCompanyRequestSchema, { ...request, participants });
      expect(result).toEqual({
        ok: false,
        errors: { participants: "Indiquez un nombre de personnes, de 1 à 500." },
      });
    }
  });

  it("needs the company and the need", () => {
    const result = parseSubmission(inCompanyRequestSchema, {
      ...request,
      company: " ",
      message: "",
    });
    expect(result).toEqual({
      ok: false,
      errors: {
        company: "Indiquez le nom de votre entreprise.",
        message: "Décrivez votre besoin.",
      },
    });
  });

  it("is reached from a training with that training in the address", () => {
    expect(inCompanyRequestHref("linux-embarque-bases")).toBe(
      "/formation-entreprise?formation=linux-embarque-bases",
    );
  });
});
