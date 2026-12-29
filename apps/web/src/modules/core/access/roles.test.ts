import type { PayloadRequest } from "payload";
import { describe, expect, it } from "vitest";

import {
  canUseAdmin,
  isContentStaff,
  isSuperAdmin,
  onlyPreparesCourses,
  siteIdsWithRole,
  type AccessUser,
} from "./roles";
import {
  canAccessAdmin,
  contentStaff,
  PUBLISHED,
  publishedOrContentStaff,
  selfOrSuperAdmin,
  siteRole,
  superAdminOnly,
  visitorAccessForNonStaff,
} from "./rules";

// Synthetic accounts, one per role of the Task 3.3 matrix (site ids 1 = upwilling, 2 = careerboost).
const superAdmin: AccessUser = { id: 1, roles: ["superAdmin"], tenants: [] };
const manager: AccessUser = { id: 2, roles: ["staff"], tenants: [{ tenant: 1, role: "manager" }] };
const volunteer: AccessUser = {
  id: 3,
  roles: ["staff"],
  tenants: [{ tenant: { id: 2 }, role: "editor" }],
};
const trainer: AccessUser = { id: 4, roles: ["trainer"], tenants: [] };
const publicAccount: AccessUser = { id: 5, roles: [], tenants: [] };
// A site row on an account without the staff role grants nothing.
const publicWithSite: AccessUser = {
  id: 6,
  roles: null,
  tenants: [{ tenant: 1, role: "manager" }],
};
const staffWithoutSite: AccessUser = { id: 7, roles: ["staff"], tenants: null };

const req = (user: AccessUser | null) => ({ req: { user } as unknown as PayloadRequest });
// The access functions only read `req`; the cast keeps the tests free of Payload's full argument types.
const call = (fn: (args: never) => unknown, user: AccessUser | null) => fn(req(user) as never);

describe("roles", () => {
  it("lets super admins, staff and trainers into the admin, never public accounts or visitors", () => {
    expect([superAdmin, manager, volunteer, trainer].map(canUseAdmin)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect([publicAccount, publicWithSite, null, undefined].map(canUseAdmin)).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it("lists the sites where a staff member holds at least a level (a manager is also an editor)", () => {
    expect(siteIdsWithRole(manager, "editor")).toEqual([1]);
    expect(siteIdsWithRole(manager, "manager")).toEqual([1]);
    expect(siteIdsWithRole(volunteer, "editor")).toEqual([2]);
    expect(siteIdsWithRole(volunteer, "manager")).toEqual([]);
  });

  it("grants no site to accounts without the staff role, or staff without sites", () => {
    expect(siteIdsWithRole(publicWithSite, "editor")).toEqual([]);
    expect(siteIdsWithRole(staffWithoutSite, "editor")).toEqual([]);
    expect(siteIdsWithRole(superAdmin, "editor")).toEqual([]);
    expect([publicWithSite, staffWithoutSite, trainer].map(isContentStaff)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("tells a trainer who is not part of the team", () => {
    const both: AccessUser = { ...manager, roles: ["staff", "trainer"] };
    expect(
      [trainer, both, manager, superAdmin, publicAccount, null].map(onlyPreparesCourses),
    ).toEqual([true, false, false, false, false, false]);
  });

  it("recognizes super admins only by their role", () => {
    expect(isSuperAdmin(superAdmin)).toBe(true);
    expect([manager, volunteer, trainer, publicAccount, null].map(isSuperAdmin)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe("access rules", () => {
  it("superAdminOnly and canAccessAdmin", () => {
    expect(call(superAdminOnly, superAdmin)).toBe(true);
    expect(call(superAdminOnly, manager)).toBe(false);
    expect(call(superAdminOnly, null)).toBe(false);
    expect(call(canAccessAdmin, trainer)).toBe(true);
    expect(call(canAccessAdmin, publicAccount)).toBe(false);
  });

  it("contentStaff: super admins and staff with a site", () => {
    expect([superAdmin, manager, volunteer].map((user) => call(contentStaff, user))).toEqual([
      true,
      true,
      true,
    ]);
    expect(
      [trainer, publicAccount, staffWithoutSite, null].map((u) => call(contentStaff, u)),
    ).toEqual([false, false, false, false]);
  });

  it("siteRole filters by the sites where the level is held", () => {
    expect(call(siteRole("manager"), superAdmin)).toBe(true);
    expect(call(siteRole("manager"), manager)).toEqual({ tenant: { in: [1] } });
    expect(call(siteRole("manager"), volunteer)).toBe(false);
    expect(call(siteRole("editor"), volunteer)).toEqual({ tenant: { in: [2] } });
    expect(call(siteRole("editor"), trainer)).toBe(false);
    expect(call(siteRole("editor"), null)).toBe(false);
  });

  it("publishedOrContentStaff gives everyone but content staff published documents only", () => {
    expect(call(publishedOrContentStaff, volunteer)).toBe(true);
    for (const user of [trainer, publicAccount, null]) {
      expect(call(publishedOrContentStaff, user)).toEqual(PUBLISHED);
    }
  });

  it("selfOrSuperAdmin keeps everyone but super admins to their own account", () => {
    expect(call(selfOrSuperAdmin, superAdmin)).toBe(true);
    expect(call(selfOrSuperAdmin, volunteer)).toEqual({ id: { equals: 3 } });
    expect(call(selfOrSuperAdmin, publicAccount)).toEqual({ id: { equals: 5 } });
    expect(call(selfOrSuperAdmin, null)).toBe(false);
  });

  it("visitorAccessForNonStaff: visitor reads for non-staff accounts, the plugin's result for staff", () => {
    const override = visitorAccessForNonStaff(PUBLISHED);
    const pluginResult = { tenant: { in: [2] } };
    const run = (user: AccessUser | null, accessKey: string) =>
      override({ accessKey, accessResult: pluginResult, ...req(user) });
    expect(run(volunteer, "update")).toBe(pluginResult);
    expect(run(null, "read")).toBe(pluginResult);
    expect(run(publicWithSite, "read")).toEqual(PUBLISHED);
    expect(run(trainer, "read")).toEqual(PUBLISHED);
    for (const key of ["create", "update", "delete", "readVersions"]) {
      expect(run(publicAccount, key)).toBe(false);
    }
  });
});
