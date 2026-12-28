import { ValidationError, type CollectionConfig } from "payload";

import { passwordProblem } from "../accounts/password";
import {
  afterResetOperation,
  beforeResetOperation,
  RESET_LINK_LIFETIME_MS,
} from "../accounts/password-reset";
import {
  canAccessAdmin,
  isSuperAdmin,
  ROLES,
  selfOrSuperAdmin,
  superAdminField,
  superAdminOnly,
  type Role,
} from "../access";

const ROLE_LABELS: Record<Role, string> = {
  superAdmin: "Super administrateur",
  staff: "Équipe (sites attribués)",
  trainer: "Formateur",
};

/**
 * Accounts (01_ARCHITECTURE.md §8, ADR-006, Task 3.3). One collection for everyone: super admins, staff,
 * trainers and, from Task 3.4, public accounts (no role). Roles are account-wide; the sites a staff member works
 * on, and their level there (`editor` or `manager`), live in the `tenants` list added by the multi-tenant plugin
 * (payload.config.ts). Only a super admin creates accounts and grants roles or sites (Task 3.3 plan, D2);
 * everyone else reads and edits their own account only.
 */
export const Users: CollectionConfig = {
  slug: "users",
  labels: { singular: "Utilisateur", plural: "Utilisateurs" },
  admin: {
    useAsTitle: "email",
    defaultColumns: ["email", "name", "roles"],
    description:
      "Comptes. Seul un super administrateur crée des comptes et attribue rôles et sites.",
  },
  auth: {
    // Payload's built-in lockout: 5 failed attempts lock the account for 10 minutes.
    maxLoginAttempts: 5,
    lockTime: 10 * 60 * 1000,
    // No login before the email address is confirmed (Task 3.4, decision Q2). Payload's own verification email
    // is never sent (hook below): sign-up queues ours, with a link to the site (core `accounts`).
    verify: true,
    // Password reset (Task 3.4c): a link works for one hour, once. Payload's own email is never sent (hooks below
    // and `accounts/password-reset`): the reset email goes through the queue, from the site or the admin.
    forgotPassword: { expiration: RESET_LINK_LIFETIME_MS },
  },
  hooks: {
    beforeOperation: [
      ({ args, operation }) => {
        // Payload would send its verification email inline, with a link to the admin. Every account creation
        // skips it: public sign-up queues its own email (ADR-007), and a super admin's accounts start verified.
        if (operation === "create") {
          return { ...args, disableVerificationEmail: true };
        }
        return args;
      },
      beforeResetOperation,
    ],
    afterOperation: [afterResetOperation],
    beforeValidate: [
      ({ data }) => {
        // Payload checks no length: the rule applies to sign-up and to an admin setting a password.
        const password: unknown = data?.password;
        if (typeof password === "string") {
          const problem = passwordProblem(password);
          if (problem !== null) {
            throw new ValidationError({
              collection: "users",
              errors: [{ path: "password", message: problem }],
            });
          }
        }
        return data;
      },
    ],
    beforeChange: [
      ({ data, operation, req }) => {
        // An account a super admin creates is vouched for (Task 3.4b plan, D3): no verification email to wait for.
        if (operation === "create" && isSuperAdmin(req.user ?? null)) {
          return { ...data, _verified: true };
        }
        return data;
      },
    ],
  },
  access: {
    // The admin panel: super admins, staff and trainers. Public accounts and visitors never.
    admin: canAccessAdmin,
    read: selfOrSuperAdmin,
    update: selfOrSuperAdmin,
    create: superAdminOnly,
    delete: superAdminOnly,
    unlock: superAdminOnly,
  },
  fields: [
    // Email and password are added by `auth`.
    {
      name: "name",
      label: "Nom",
      type: "text",
    },
    {
      name: "roles",
      label: "Rôles",
      type: "select",
      hasMany: true,
      options: ROLES.map((value) => ({ value, label: ROLE_LABELS[value] })),
      // Sensitive: granting a role is a super admin's decision, never the account holder's (no self-promotion).
      access: { create: superAdminField, update: superAdminField },
      admin: {
        description:
          "Aucun rôle : compte public, sans accès à l'administration. « Équipe » : travaille sur les sites attribués ci-dessous. " +
          "« Formateur » : prépare ses cours en ligne ; ajoutez-lui le site de l’académie ci-dessous, sans quoi il ne voit aucun cours.",
      },
    },
  ],
};
