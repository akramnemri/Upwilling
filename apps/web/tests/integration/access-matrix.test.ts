import { type CollectionSlug, createLocalReq, getPayload, type Payload } from "payload";
import { afterAll, beforeAll, expect, it } from "vitest";

import { SEED_PUBLIC, SEED_STAFF, seed } from "../../scripts/seed-data";
import config from "../../src/payload.config";
import { type ActingUser, findActingUser } from "./support";

// Every collection at once (Task 5.9): a new one that forgets its access rules falls back to Payload's « any logged-in
// account », members and donors included. Each module's own tests cover its staff.
let payload: Payload;
let member: ActingUser;

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  member = await findActingUser(payload, SEED_PUBLIC.email);
}, 120_000);

afterAll(async () => {
  await payload.destroy();
});

/** Payload's own table, without any address in the API (`endpoints: false`). */
const NOT_EXPOSED = new Set<string>(["payload-migrations"]);

/** Rules Payload fills in although the action does not exist there. */
const exists = (action: string, collection: { auth?: unknown; versions?: unknown }): boolean =>
  (action !== "unlock" || Boolean(collection.auth)) &&
  (action !== "readVersions" || Boolean(collection.versions));

/** « collection: action » for everything this person may do, on at least some documents. */
async function allowed(user: ActingUser | null, actions: readonly string[]): Promise<string[]> {
  const req = await createLocalReq(user === null ? {} : { user }, payload);
  const found: string[] = [];
  for (const { config: collection } of Object.values(payload.collections)) {
    for (const action of actions) {
      const rule = collection.access[action as "read"] as
        ((args: { req: typeof req }) => unknown) | undefined;
      if (NOT_EXPOSED.has(collection.slug) || !exists(action, collection)) {
        continue;
      }
      if (rule !== undefined && (await rule({ req }))) {
        found.push(`${collection.slug satisfies CollectionSlug}: ${action}`);
      }
    }
  }
  return found.sort();
}

const WRITES = ["create", "update", "delete", "unlock"];

it("a visitor writes nothing, anywhere", async () => {
  expect(await allowed(null, WRITES)).toEqual([]);
});

it("a public account writes only its own account and its own admin preferences", async () => {
  expect(await allowed(member, WRITES)).toEqual([
    "payload-preferences: create",
    "payload-preferences: delete",
    "payload-preferences: update",
    "users: update",
  ]);
});

const PUBLIC_READS = [
  "documents: read",
  "media: read",
  "membership-plans: read",
  "navigation: read",
  "news: read",
  "pages: read",
  "public-sessions: read",
  "redirects: read",
  "site-settings: read",
  "trainer-profiles: read",
  "trainings: read",
];

it("a visitor reads public content only, never its drafts", async () => {
  expect(await allowed(null, ["read", "readVersions"])).toEqual(PUBLIC_READS);
});

it("a public account reads that and its own records", async () => {
  expect(await allowed(member, ["read", "readVersions"])).toEqual(
    [
      ...PUBLIC_READS,
      "company-orders: read",
      "invoices: read",
      "memberships: read",
      "payload-preferences: read",
      "receipts: read",
      "seat-reservations: read",
      "users: read",
    ].sort(),
  );
});

it("following a course adds reading its content, and nothing else", async () => {
  const actions = ["read", "readVersions", ...WRITES];
  // The seed gave them an access. The academy's switch is off by default: an access alone opens nothing.
  const before = await allowed(member, actions);
  await payload.update({
    collection: "site-settings",
    where: { "tenant.slug": { equals: "upwilling" } },
    data: { features: { onlineCourses: true } },
    overrideAccess: true,
  });
  const after = await allowed(member, actions);
  expect(after.filter((entry) => !before.includes(entry))).toEqual([
    "course-files: read",
    "courses: read",
    "lessons: read",
    "modules: read",
  ]);
});

it("staff keep the editing locks the admin needs", async () => {
  const volunteer = await findActingUser(payload, SEED_STAFF.careerboost.email);
  expect(await allowed(volunteer, ["read", ...WRITES])).toEqual(
    expect.arrayContaining(
      ["create", "delete", "read", "update"].map((action) => `payload-locked-documents: ${action}`),
    ),
  );
});
