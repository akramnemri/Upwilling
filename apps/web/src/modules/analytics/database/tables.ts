/**
 * Everything the analytics database may hold (Task 9.2, DA-07, ADR-044): the copy writes these tables and columns, and drops any
 * other it finds in its schema. A new line here is a decision about personal data: never a name, an address, a free text, a
 * reference, a number of invoice, the id of an account, a session or an exact day. Meanings for the analyst:
 * docs/modules/analytics-database.md. The descriptions are stored in the database, where Metabase shows them.
 *
 * Free of Payload and Next.js imports.
 */

/** The schema of the copy. The application's database has none of that name: a wrong address cannot harm it. */
export const COPY_SCHEMA = "stats";

type ColumnType = "text" | "date" | "integer" | "numeric" | "boolean" | "timestamp with time zone";
type Column = { readonly type: ColumnType; readonly description: string };
type Table = {
  readonly description: string;
  readonly columns: Readonly<Record<string, Column>>;
};

const MONTH = { type: "date", description: "Premier jour du mois (heure de Paris)" } as const;
const SITE = { type: "text", description: "Site : upwilling ou careerboost" } as const;
const TRAINING = {
  type: "text",
  description: "Formation (trainings.training), ou « autres » : les petites et les non publiées",
} as const;
/** A number about people: tens only, null below ten. */
const people = (description: string) =>
  ({ type: "integer", description: `${description}. À la dizaine ; vide = moins de 10` }) as const;
const euros = (description: string) =>
  ({
    type: "integer",
    description: `${description}, en euros, à la centaine. Vide si moins de 10 payeurs, ou si un seul fait plus de la moitié`,
  }) as const;

export const COPY_TABLES = {
  copy_info: {
    description: "Date de la copie et mois couverts (une seule ligne)",
    columns: {
      copied_at: { type: "timestamp with time zone", description: "Heure de la dernière copie" },
      first_month: { type: "date", description: "Premier mois couvert" },
      last_month: { type: "date", description: "Dernier mois terminé" },
    },
  },
  trainings: {
    description: "Formations publiées sur le site",
    columns: {
      training: { type: "text", description: "Adresse de la formation : la clé des autres tables" },
      title: { type: "text", description: "Titre public" },
      theme: { type: "text", description: "Thème" },
      level: { type: "text", description: "Niveau" },
      format: { type: "text", description: "onSite, remote ou hybrid" },
      duration_hours: { type: "numeric", description: "Durée en heures" },
      on_quote: { type: "boolean", description: "Prix sur devis" },
    },
  },
  page_views: {
    description: "Pages vues par mois, mois en cours compris",
    columns: {
      month: MONTH,
      site: SITE,
      page: { type: "text", description: "Adresse de la page, ou « autres » pour les petites" },
      views: people("Pages vues (pas des visiteurs)"),
    },
  },
  referrers: {
    description: "Sites d’où viennent les visites, mois en cours compris",
    columns: {
      month: MONTH,
      site: SITE,
      domain: { type: "text", description: "Domaine d’origine, ou « autres » pour les petits" },
      visits: people("Visites venues de ce domaine"),
    },
  },
  site_activity: {
    description: "Formulaires, adhésions et dons, comptés par le site",
    columns: {
      month: MONTH,
      site: SITE,
      volunteer_applications: people("Candidatures de bénévoles"),
      contact_messages: people("Messages de contact"),
      memberships_started: people("Adhésions commencées"),
      memberships_paid: people("Adhésions payées"),
      donations_started: people("Dons commencés"),
      donations_received: people("Dons reçus"),
    },
  },
  order_funnel: {
    description: "Parcours d’achat des entreprises, selon le mois de la commande",
    columns: {
      month: MONTH,
      training: TRAINING,
      forms_opened: people("Formulaires de commande ouverts"),
      orders_placed: people("Commandes passées"),
      placed_by_transfer: people("dont à payer par virement"),
      payment_pages_opened: people("Pages de paiement par carte ouvertes"),
      orders_paid: people("Commandes payées"),
      paid_with_reduction: people("dont avec une réduction"),
      cancelled_by_buyer: people("Annulées par l’acheteur"),
      cancelled_unpaid: people("Annulées faute de paiement"),
      cancelled_with_session: people("Annulées avec la session"),
      to_refund: people("À rembourser"),
    },
  },
  paid_orders: {
    description: "Commandes d’entreprises selon le mois du paiement, remboursements non déduits",
    columns: {
      month: MONTH,
      training: TRAINING,
      orders: people("Commandes payées"),
      seats: people("Places achetées"),
      amount_euros: euros("Montant payé"),
    },
  },
  session_seats: {
    description: "Sessions publiques selon le mois où elles commencent",
    columns: {
      month: MONTH,
      training: TRAINING,
      sessions: { type: "integer", description: "Sessions ouvertes, nombre exact (public)" },
      seats_offered: { type: "integer", description: "Places proposées, nombre exact" },
      seats_taken: people("Places confirmées"),
    },
  },
  course_progress: {
    description: "Suivi des cours en ligne, selon le mois d’ouverture de l’accès",
    columns: {
      month: MONTH,
      training: TRAINING,
      accesses_opened: people("Accès ouverts"),
      started: people("Cours commencés"),
      reached_25: people("Un quart des leçons terminé"),
      reached_50: people("La moitié des leçons terminée"),
      reached_75: people("Trois quarts des leçons terminés"),
      completed: people("Cours terminés"),
      ended_unfinished: people("Accès finis avant la fin du cours"),
    },
  },
  memberships: {
    description: "Adhésions selon le mois du paiement",
    columns: {
      month: MONTH,
      memberships: people("Adhésions payées"),
      renewals: people("dont renouvellements"),
      amount_euros: euros("Montant payé"),
    },
  },
  donations: {
    description: "Dons selon le mois du paiement",
    columns: {
      month: MONTH,
      donations: people("Dons reçus"),
      amount_euros: euros("Montant reçu"),
    },
  },
} as const satisfies Record<string, Table>;

export type CopyTable = keyof typeof COPY_TABLES;
export const COPY_TABLE_NAMES = Object.keys(COPY_TABLES) as CopyTable[];

type ValueOf<Type extends ColumnType> = Type extends "integer" | "numeric"
  ? number | null
  : Type extends "boolean"
    ? boolean | null
    : string;

/** What the copy writes: every column of every table, and nothing else. */
export type CopyRows = {
  readonly [Name in CopyTable]: readonly {
    readonly [
      Key in keyof (typeof COPY_TABLES)[Name]["columns"]
    ]: (typeof COPY_TABLES)[Name]["columns"][Key] extends { type: infer Type extends ColumnType }
      ? ValueOf<Type>
      : never;
  }[];
};

export const columnsOf = (table: CopyTable): [name: string, column: Column][] =>
  Object.entries(COPY_TABLES[table].columns);
