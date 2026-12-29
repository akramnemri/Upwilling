import { ValidationError, type CollectionConfig } from "payload";

import { passwordProblem } from "../accounts/password";
import {
  afterResetOperation,
  beforeResetOperation,
  RESET_LINK_LIFETIME_MS,
} from "../accounts/password-reset";
import {
  completeTrainerAccount,
  createAccounts,
  readAccounts,
  welcomeTrainer,
} from "../accounts/trainers";
import {
  canAccessAdmin,
  canUseAdmin,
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
 * (payload.config.ts). Only a super admin grants roles or sites (Task 3.3 plan, D2). The
 * academy's managers create trainers' accounts, with that role only, and read them (Task 8.4). Everyone else reads and edits
 * their own account only.
 */
export const Users: CollectionConfig = {
  slug: "users",
  labels: { singular: "Utilisateur", plural: "Utilisateurs" },
  admin: {
    useAsTitle: "email",
    defaultColumns: ["email", "name", "roles"],
    description:
      "Pour ajouter un formateur ou une formatrice : « Créer », son adresse, son nom et un mot de passe provisoire. La personne " +
      "reçoit un e-mail pour choisir le sien. Si l’adresse a déjà un compte, un super administrateur lui ajoute le rôle « Formateur ». " +
      "Lui seul crée les autres comptes et change rôles et sites.",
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
      completeTrainerAccount,
    ],
    beforeChange: [
      ({ data, operation, req }) => {
        // An account created in the admin is vouched for (Task 3.4b plan, D3): no verification email to wait for.
        if (operation === "create" && canUseAdmin(req.user)) {
          return { ...data, _verified: true };
        }
        return data;
      },
    ],
    afterChange: [welcomeTrainer],
  },
  access: {
    // The admin panel: super admins, staff and trainers. Public accounts and visitors never.
    admin: canAccessAdmin,
    read: readAccounts,
    update: selfOrSuperAdmin,
    create: createAccounts,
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
          "« Formateur » : prépare ses cours en ligne ; le site de l’académie est ajouté tout seul à son compte.",
      },
    },
  ],
};
