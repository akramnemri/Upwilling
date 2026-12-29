import {
  APIError,
  type Access,
  type CollectionAfterChangeHook,
  type CollectionBeforeValidateHook,
  type PayloadRequest,
  type Where,
} from "payload";

import { getEnv } from "../../../lib/env";
import type { User } from "../../../payload-types";
import { queueEmail } from "../../notifications";
import { hasRole, isSuperAdmin, selfOrSuperAdmin } from "../access";
import { siteIdOf, worksOnSite } from "../access/one-site";
import type { TenantSlug } from "../tenancy/hosts";
import { adminUrl } from "../tenancy/site-url";

/**
 * Trainers' accounts (Task 8.4, AC-18, ADR-039). The academy's managers create them and read them, nothing more: every other role,
 * and every change to someone else's account, stays with the super admins.
 */

/** Trainers prepare the academy's courses: the association has none. */
const TRAINERS_SITE: TenantSlug = "upwilling";

export const TRAINER_IN_TEAM_MESSAGE =
  "Cette personne est aussi dans l’équipe : ajoutez vous-même « UpWilling Académie » à ses sites, avec le niveau voulu. Elle pourra y modifier des pages.";

const managesTrainers = (req: PayloadRequest): Promise<boolean> =>
  worksOnSite(req, TRAINERS_SITE, "manager");

/** Super admins create any account; the academy's managers create trainers only (`completeTrainerAccount`). */
export const createAccounts: Access = ({ req }) => managesTrainers(req);

/** Own account; for the academy's managers, the trainers' too, to choose one for a course and to know who wrote to them. */
export const readAccounts: Access = async (args) => {
  const own = await selfOrSuperAdmin(args);
  return typeof own === "object" && (await managesTrainers(args.req))
    ? ({ or: [own, { roles: { contains: "trainer" } }] } satisfies Where)
    : own;
};

type Row = NonNullable<User["tenants"]>[number];
const siteOf = ({ tenant }: Row): number => (typeof tenant === "object" ? tenant.id : tenant);

/**
 * Without the academy in its sites, a trainer's account sees no course: it is added here, so that nobody has to think of it. The
 * row gives a trainer no right on the site's pages (`siteIdsWithRole`). It would to a member of the team: then a person decides.
 */
export const completeTrainerAccount: CollectionBeforeValidateHook<User> = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  // Sign-up, seeds and scripts have no user.
  if (data === undefined || req.user === null) {
    return data;
  }
  if (!isSuperAdmin(req.user)) {
    // Only an academy manager may create (`createAccounts`). Whatever roles and sites were sent are replaced.
    return operation === "create"
      ? {
          ...data,
          roles: ["trainer"],
          tenants: [{ tenant: await siteIdOf(req, TRAINERS_SITE), role: "editor" }],
        }
      : data;
  }
  const roles = data.roles ?? originalDoc?.roles ?? [];
  const sites = data.tenants ?? originalDoc?.tenants ?? [];
  if (!roles.includes("trainer") || roles.includes("superAdmin")) {
    return data;
  }
  const academy = await siteIdOf(req, TRAINERS_SITE);
  if (sites.some((row) => siteOf(row) === academy)) {
    return data;
  }
  if (roles.includes("staff")) {
    throw new APIError(TRAINER_IN_TEAM_MESSAGE, 400, undefined, true);
  }
  return { ...data, tenants: [...sites, { tenant: academy, role: "editor" }] };
};

/** Tells a new trainer that the account exists, and how to choose a password that only they know. */
export const welcomeTrainer: CollectionAfterChangeHook<User> = async ({ doc, operation, req }) => {
  if (operation === "create" && req.user !== null && hasRole(doc, "trainer")) {
    const { admin, routes } = req.payload.config;
    await queueEmail(
      req.payload,
      {
        to: doc.email,
        template: "trainerAccountCreated",
        site: TRAINERS_SITE,
        url: `${adminUrl(getEnv())}${routes.admin}${admin.routes.forgot}`,
      },
      { req },
    );
  }
  return doc;
};
