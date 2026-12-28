import { getPayload, type Payload } from "payload";
import { afterAll, beforeAll, expect, it } from "vitest";

import { SEED_STAFF, seed } from "../../scripts/seed-data";
import config from "../../src/payload.config";
import type { User } from "../../src/payload-types";

// Payload skips field validation when saving a draft, and the multi-tenant plugin refuses a foreign tenant in a
// field validation: this checks that a draft cannot be used to write into the other site.
let payload: Payload;
let volunteer: User & { collection: "users" };
const tenantId: Record<string, number> = {};

beforeAll(async () => {
  payload = await getPayload({ config });
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  await seed(payload);
  for (const t of (await payload.find({ collection: "tenants", overrideAccess: true })).docs) {
    tenantId[t.slug] = t.id;
  }
  const found = await payload.find({
    collection: "users",
    where: { email: { equals: SEED_STAFF.careerboost.email } },
    depth: 0,
    overrideAccess: true,
  });
  volunteer = { ...found.docs[0]!, collection: "users" };
}, 120_000);

afterAll(async () => {
  await payload.destroy();
});

it("staff cannot create a draft page in the other site", async () => {
  await expect(
    payload.create({
      collection: "pages",
      data: { title: "Intrusion", slug: "intrusion-brouillon", tenant: tenantId.upwilling! },
      draft: true,
      user: volunteer,
      overrideAccess: false,
    }),
  ).rejects.toMatchObject({ data: { errors: [{ path: "tenant" }] } });
});

it("staff cannot move a draft page to the other site", async () => {
  const page = await payload.create({
    collection: "pages",
    data: { title: "À moi", slug: "a-moi", tenant: tenantId.careerboost! },
    draft: true,
    user: volunteer,
    overrideAccess: false,
  });
  await expect(
    payload.update({
      collection: "pages",
      id: page.id,
      data: { tenant: tenantId.upwilling! },
      draft: true,
      user: volunteer,
      overrideAccess: false,
    }),
  ).rejects.toMatchObject({ data: { errors: [{ path: "tenant" }] } });
});
