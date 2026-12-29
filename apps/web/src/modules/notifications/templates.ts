/**
 * Transactional email templates (ADR-012, Task 3.4a). French copy, plain HTML plus a text version (some clients
 * and screen readers prefer it). Rendering is pure: the job looks up the site name and passes it in.
 *
 * `verifyEmail` and `accountExists` are sent by sign-up (Task 3.4b), `resetPassword` by the reset flow
 * (Task 3.4c); `contactReceived`, `volunteerReceived` (Task 5.4) and `inCompanyRequestReceived` (Task 6.3) tell the
 * site's team that a form was sent and never say who wrote or what; `test` proves the chain (queue → worker → SMTP) without an account.
 */
export const EMAIL_TEMPLATES = [
  "test",
  "verifyEmail",
  "accountExists",
  "resetPassword",
  "contactReceived",
  "volunteerReceived",
  "inCompanyRequestReceived",
  "trainerAccountCreated",
] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

/** Templates whose message is built around a link (verification, password reset). */
export const LINK_TEMPLATES: readonly EmailTemplate[] = [
  "verifyEmail",
  "accountExists",
  "resetPassword",
  "trainerAccountCreated",
];

export type TemplateParams = {
  /** Name of the site the email comes from, as visitors know it (site settings). */
  siteName: string;
  /** Absolute https (or local http) link, required by the link templates. */
  url?: string | undefined;
  /** Number of the message in the admin, for the internal notifications. */
  reference?: string | undefined;
};

export type RenderedEmail = { subject: string; html: string; text: string };

/** Escapes text for HTML element content and double-quoted attributes. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export class MissingTemplateLinkError extends Error {
  constructor(readonly template: EmailTemplate) {
    super(`email template '${template}' needs an http(s) url`);
    this.name = "MissingTemplateLinkError";
  }
}

function requireLink(template: EmailTemplate, url: string | undefined): string {
  if (url === undefined || !/^https?:\/\//.test(url)) {
    throw new MissingTemplateLinkError(template);
  }
  return url;
}

/** One message: `sendEmail` picks it from the templates below, other modules may bring their own. */
export type EmailContent = {
  subject: string;
  /** Paragraphs before the link (or the whole message). */
  intro: string[];
  link?: { label: string; url: string };
  /** Paragraphs after the link. */
  outro: string[];
};

/** Internal notification (Task 5.4): where to read the message, nothing about its author. */
function received(what: string, siteName: string, reference: string | undefined): EmailContent {
  const number = reference === undefined ? "" : ` n° ${reference}`;
  return {
    subject: `${what}${number} — ${siteName}`,
    intro: [
      `${what}${number} : un visiteur vient d'envoyer un formulaire sur le site ${siteName}.`,
      "Pour le lire et y répondre, ouvrez « Messages reçus » dans l'administration du site.",
    ],
    outro: [
      "Pour protéger les données du visiteur, cet e-mail ne contient ni son nom ni son message.",
    ],
  };
}

export function contentFor(
  template: EmailTemplate,
  { siteName, url, reference }: TemplateParams,
): EmailContent {
  switch (template) {
    case "test":
      return {
        subject: `Message de test — ${siteName}`,
        intro: [
          "Ce message confirme que l'envoi des e-mails fonctionne.",
          "Il n'appelle aucune action de votre part.",
        ],
        outro: [],
      };
    case "verifyEmail":
      return {
        subject: `Confirmez votre adresse e-mail — ${siteName}`,
        intro: [
          `Bienvenue sur ${siteName}.`,
          "Pour activer votre compte, confirmez votre adresse e-mail en ouvrant le lien ci-dessous.",
        ],
        link: { label: "Confirmer mon adresse e-mail", url: requireLink(template, url) },
        outro: ["Si vous n'avez pas créé de compte, ignorez ce message : rien ne sera activé."],
      };
    case "accountExists":
      // Sign-up with an address that already has an account (Task 3.4b plan, D2): the page says the same as for a
      // new account, so it never reveals which addresses are registered; only the mailbox owner learns it.
      return {
        subject: `Vous avez déjà un compte — ${siteName}`,
        intro: [
          "Quelqu'un, peut-être vous, a demandé à créer un compte avec cette adresse e-mail.",
          "Un compte existe déjà avec cette adresse : il est commun aux sites UpWilling et Career Boost.",
        ],
        link: { label: "Me connecter", url: requireLink(template, url) },
        outro: [
          "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : rien n'a changé.",
        ],
      };
    case "resetPassword":
      return {
        subject: `Réinitialisation de votre mot de passe — ${siteName}`,
        intro: [
          "Vous avez demandé à changer le mot de passe de votre compte.",
          "Ouvrez le lien ci-dessous pour en choisir un nouveau. Il ne fonctionne qu'une fois, pendant une heure.",
        ],
        link: { label: "Choisir un nouveau mot de passe", url: requireLink(template, url) },
        outro: [
          "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : votre mot de passe reste inchangé.",
        ],
      };
    case "trainerAccountCreated":
      return {
        subject: `Votre compte de formation — ${siteName}`,
        intro: [
          `${siteName} vous a créé un compte pour préparer vos cours en ligne.`,
          "Choisissez d'abord votre mot de passe : ouvrez le lien ci-dessous et indiquez cette adresse e-mail. Vous recevrez un second message.",
        ],
        link: { label: "Choisir mon mot de passe", url: requireLink(template, url) },
        outro: ["Si ce message ne vous concerne pas, ignorez-le."],
      };
    case "contactReceived":
      return received("Nouvelle demande de contact", siteName, reference);
    case "volunteerReceived":
      return received("Nouvelle candidature bénévole", siteName, reference);
    case "inCompanyRequestReceived":
      return received("Nouvelle demande de formation intra", siteName, reference);
  }
}

export function renderEmail(template: EmailTemplate, params: TemplateParams): RenderedEmail {
  return renderContent(contentFor(template, params), params.siteName);
}

export function renderContent(content: EmailContent, siteName: string): RenderedEmail {
  const paragraphs = (lines: string[]) =>
    lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("\n");
  const link =
    content.link === undefined
      ? ""
      : `<p><a href="${escapeHtml(content.link.url)}">${escapeHtml(content.link.label)}</a></p>\n`;
  const html = [
    '<!DOCTYPE html>\n<html lang="fr">\n<head><meta charset="utf-8"></head>\n<body>',
    paragraphs(content.intro),
    link + paragraphs(content.outro),
    `<p>— ${escapeHtml(siteName)}</p>`,
    "</body>\n</html>",
  ]
    .filter((part) => part !== "")
    .join("\n");
  const text = [
    ...content.intro,
    ...(content.link === undefined ? [] : [`${content.link.label} : ${content.link.url}`]),
    ...content.outro,
    `— ${siteName}`,
  ].join("\n\n");
  return { subject: content.subject, html, text };
}
