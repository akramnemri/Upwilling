import { sql } from "@payloadcms/db-postgres";
import {
  commitTransaction,
  createLocalReq,
  initTransaction,
  killTransaction,
  type CollectionSlug,
  type Payload,
  type PayloadRequest,
  type Where,
} from "payload";

import { normalizeError } from "../lib/errors";
import type { TenantSlug } from "../modules/core";

/**
 * Adds and removes the sample content (docs/runbooks/sample-content.md).
 *
 * Every document it creates is written down in Payload's own key-value table, in the same transaction: the list is
 * therefore exact, and needs no table of its own. It never changes a document that exists, whoever wrote it, and
 * removes only what is on the list, unchanged and used by nothing else.
 */
const LIST = "payload-kv";
const KEY_PREFIX = "sample-content:";

type SampleCollection = Extract<
  CollectionSlug,
  | "media"
  | "pages"
  | "news"
  | "navigation"
  | "trainings"
  | "public-sessions"
  | "membership-plans"
  | "courses"
  | "modules"
  | "lessons"
  | "course-files"
  | "course-reviews"
>;
/** Collections with drafts: a change waiting there counts as a person's work. */
const WITH_DRAFTS: ReadonlySet<SampleCollection> = new Set<SampleCollection>([
  "pages",
  "news",
  "trainings",
  "courses",
  "modules",
  "lessons",
]);

export type SampleDocument = { collection: SampleCollection; id: number };
type Recorded = SampleDocument & { updatedAt: string };

export type SampleContext = {
  payload: Payload;
  /** Carries the transaction: to be given to every operation. */
  req: PayloadRequest;
  tenant: number;
  today: Date;
  /** The document of an item added before, or null when it is not ours or no longer exists. */
  ref: (key: string) => number | null;
};

export type SampleItem = {
  key: string;
  /** For the report, in French. */
  label: string;
  site: TenantSlug;
  /** What a person may already have written in its place: then the item is left out. */
  taken?: { collection: SampleCollection; where: Where };
  /** Items it cannot exist without. */
  needs?: readonly string[];
  /** The first document returned is the one `ref` gives; the others are parts of it, parents first. */
  create: (context: SampleContext) => Promise<SampleDocument[]>;
};

export type SampleOutcome = { label: string; result: string };
export type SampleReport = { done: SampleOutcome[]; left: SampleOutcome[] };

const system = { overrideAccess: true, depth: 0 } as const;

/** Runs `work` in a transaction of its own. */
async function inTransaction<T>(
  payload: Payload,
  work: (req: PayloadRequest) => Promise<T>,
): Promise<T> {
  const req = await createLocalReq({}, payload);
  if (!(await initTransaction(req))) {
    throw new Error("The sample content needs a database with transactions.");
  }
  try {
    const result = await work(req);
    await commitTransaction(req);
    return result;
  } catch (error) {
    await killTransaction(req);
    throw error;
  }
}

async function readList(payload: Payload): Promise<Map<string, { id: number; list: Recorded[] }>> {
  const { docs } = await payload.find({
    collection: LIST,
    where: { key: { like: KEY_PREFIX } },
    pagination: false,
    ...system,
  });
  return new Map(
    docs
      .filter(({ key }) => key.startsWith(KEY_PREFIX))
      .map(({ id, key, data }) => [
        key.slice(KEY_PREFIX.length),
        { id, list: (data as { documents: Recorded[] }).documents },
      ]),
  );
}

/** When the document last changed, a waiting draft included; null once deleted. */
async function lastChange(
  payload: Payload,
  { collection, id }: SampleDocument,
  req?: PayloadRequest,
): Promise<string | null> {
  const doc = (await payload.findByID({
    collection,
    id,
    draft: WITH_DRAFTS.has(collection),
    disableErrors: true,
    ...system,
    ...(req === undefined ? {} : { req }),
  })) as { updatedAt: string } | null;
  return doc?.updatedAt ?? null;
}

async function tenantIds(payload: Payload): Promise<Record<TenantSlug, number>> {
  const { docs } = await payload.find({ collection: "tenants", pagination: false, ...system });
  const id = (slug: TenantSlug): number => {
    const tenant = docs.find((candidate) => candidate.slug === slug);
    if (tenant === undefined) {
      throw new Error(`The site ${slug} is missing: run the migrations first.`);
    }
    return tenant.id;
  };
  return { upwilling: id("upwilling"), careerboost: id("careerboost") };
}

/** Creates the documents of an item and writes them on the list, or does neither. */
function createItem(
  { key, create }: SampleItem,
  context: Omit<SampleContext, "req">,
): Promise<SampleDocument[]> {
  const { payload } = context;
  return inTransaction(payload, async (req) => {
    const created = await create({ ...context, req });
    const recorded: Recorded[] = [];
    for (const document of created) {
      const updatedAt = await lastChange(payload, document, req);
      if (updatedAt === null) {
        throw new Error(`${key}: a document just created cannot be read.`);
      }
      recorded.push({ ...document, updatedAt });
    }
    // The key is unique in the database: of two commands run at the same time, one stops here and undoes its item.
    await payload.create({
      collection: LIST,
      data: { key: `${KEY_PREFIX}${key}`, data: { documents: recorded } },
      req,
      ...system,
    });
    return created;
  });
}

export async function addSampleContent(
  payload: Payload,
  items: readonly SampleItem[],
  today: Date,
): Promise<SampleReport> {
  const tenants = await tenantIds(payload);
  const known = await readList(payload);
  const refs = new Map<string, number>();
  const report: SampleReport = { done: [], left: [] };

  for (const item of items) {
    const { key, label } = item;
    const leave = (result: string) => report.left.push({ label, result });
    const before = known.get(key)?.list[0];
    if (before !== undefined) {
      if ((await lastChange(payload, before)) === null) {
        leave("supprimé par une personne : pas recréé");
      } else {
        refs.set(key, before.id);
        leave("déjà ajouté");
      }
      continue;
    }
    const tenant = tenants[item.site];
    if (item.taken !== undefined) {
      const { totalDocs } = await payload.count({
        collection: item.taken.collection,
        where: { and: [{ tenant: { equals: tenant } }, item.taken.where] },
        overrideAccess: true,
      });
      if (totalDocs > 0) {
        leave("il existe déjà un contenu à cette place : gardé tel quel");
        continue;
      }
    }
    if ((item.needs ?? []).some((need) => !refs.has(need))) {
      leave("dépend d’un contenu qui n’a pas été ajouté");
      continue;
    }
    const documents = await createItem(item, {
      payload,
      tenant,
      today,
      ref: (other) => refs.get(other) ?? null,
    });
    if (documents[0] !== undefined) {
      refs.set(key, documents[0].id);
    }
    report.done.push({ label, result: "ajouté" });
  }
  return report;
}

type Executor = { execute: (query: unknown) => Promise<{ rows: Record<string, unknown>[] }> };

const tableOf = (collection: string): string => collection.replaceAll("-", "_");
const idsOf = (documents: readonly SampleDocument[], table: string) =>
  sql.join(
    documents.filter(({ collection }) => tableOf(collection) === table).map(({ id }) => sql`${id}`),
    sql`, `,
  );

type Link = { table: string; column: string; versionsOf: string | undefined };

/** The columns of the database that point at `target`, without what belongs to the document itself. */
async function linksTo(drizzle: Executor, target: string): Promise<Link[]> {
  const { rows } = await drizzle.execute(sql`
    SELECT source.relname AS "table", attribute.attname AS "column"
    FROM pg_constraint AS link
    JOIN pg_class AS source ON source.oid = link.conrelid
    JOIN pg_attribute AS attribute ON attribute.attrelid = link.conrelid AND attribute.attnum = link.conkey[1]
    WHERE link.contype = 'f' AND link.confrelid = to_regclass(${`public.${target}`})`);
  return (
    rows
      .map((row) => {
        const table = String(row.table);
        return { table, column: String(row.column), versionsOf: /^_(.+)_v$/.exec(table)?.[1] };
      })
      // Its translations, lists and versions; then Payload's editing locks and preferences.
      .filter(
        ({ table, column, versionsOf }) =>
          column !== "_parent_id" &&
          !(column === "parent_id" && (versionsOf !== undefined || table.endsWith("_rels"))) &&
          !table.startsWith("payload_"),
      )
  );
}

/** Whether a row that is not part of `documents` uses this link to one of them. */
async function isLinkUsed(
  drizzle: Executor,
  documents: readonly SampleDocument[],
  target: string,
  { table, column, versionsOf }: Link,
): Promise<boolean> {
  const owner = versionsOf ?? table;
  const ownerId = sql.identifier(versionsOf === undefined ? "id" : "parent_id");
  const isOurs = documents.some(({ collection }) => tableOf(collection) === owner);
  const outside = isOurs ? sql`AND ${ownerId} NOT IN (${idsOf(documents, owner)})` : sql``;
  const { rows } = await drizzle.execute(sql`
    SELECT 1 FROM ${sql.identifier(table)}
    WHERE ${sql.identifier(column)} IN (${idsOf(documents, target)}) ${outside} LIMIT 1`);
  return rows.length > 0;
}

/**
 * Whether anything outside `documents` points at one of them: asked of the database itself, so that a future
 * collection counts without a change here. A deletion would otherwise empty the link without a word.
 */
async function isUsedElsewhere(
  payload: Payload,
  documents: readonly SampleDocument[],
): Promise<boolean> {
  const { drizzle } = payload.db as unknown as { drizzle: Executor };
  for (const target of new Set(documents.map(({ collection }) => tableOf(collection)))) {
    for (const link of await linksTo(drizzle, target)) {
      if (await isLinkUsed(drizzle, documents, target, link)) {
        return true;
      }
    }
  }
  for (const { collection, id } of documents) {
    if (collection === "media" && (await isShownInBlocks(drizzle, id))) {
      return true;
    }
  }
  return false;
}

/** The blocks of a page are stored as JSON: the database knows no link from them to the images they show. */
async function isShownInBlocks(drizzle: Executor, image: number): Promise<boolean> {
  const { rows } = await drizzle.execute(sql`
    SELECT table_name AS "table", column_name AS "column" FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type = 'jsonb' AND table_name NOT LIKE 'payload\\_%'`);
  for (const { table, column } of rows) {
    const found = await drizzle.execute(sql`
      SELECT 1 FROM ${sql.identifier(String(table))}
      WHERE jsonb_path_exists(
        ${sql.identifier(String(column))},
        '$.**.image ? (@ == $id || @ == $text)',
        ${JSON.stringify({ id: image, text: String(image) })}::jsonb
      ) LIMIT 1`);
    if (found.rows.length > 0) {
      return true;
    }
  }
  return false;
}

/** Why the documents of an item must stay, in French, or null. */
async function reasonToKeep(
  payload: Payload,
  recorded: readonly Recorded[],
): Promise<string | null> {
  for (const document of recorded) {
    if ((await lastChange(payload, document)) !== document.updatedAt) {
      return "modifié par une personne : gardé";
    }
  }
  return (await isUsedElsewhere(payload, recorded)) ? "utilisé ailleurs : gardé" : null;
}

export async function removeSampleContent(
  payload: Payload,
  items: readonly SampleItem[],
): Promise<SampleReport> {
  const labels = new Map(items.map(({ key, label }) => [key, label]));
  const report: SampleReport = { done: [], left: [] };
  // Last added first: an article goes before its image, a session before its training.
  const rows = [...(await readList(payload))].toSorted(([, a], [, b]) => b.id - a.id);

  for (const [key, { id, list }] of rows) {
    const label = labels.get(key) ?? key;
    const present: Recorded[] = [];
    for (const document of list) {
      if ((await lastChange(payload, document)) !== null) {
        present.push(document);
      }
    }
    const reason = present.length === 0 ? null : await reasonToKeep(payload, present);
    if (reason !== null) {
      report.left.push({ label, result: reason });
      continue;
    }
    try {
      await inTransaction(payload, async (req) => {
        for (const { collection, id: documentId } of present.toReversed()) {
          await payload.delete({ collection, id: documentId, req, ...system });
        }
        await payload.delete({ collection: LIST, id, req, ...system });
      });
      report.done.push({ label, result: present.length === 0 ? "déjà supprimé" : "retiré" });
    } catch (error) {
      payload.logger.error({ err: normalizeError(error), msg: `Sample content: ${key} stays` });
      report.left.push({ label, result: "le site a refusé la suppression : gardé" });
    }
  }
  return report;
}
