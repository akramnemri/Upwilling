import type { CollectionConfig } from "payload";

import {
  canAccessAdmin,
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
          "Aucun rôle : compte public, sans accès à l'administration. « Équipe » : travaille sur les sites attribués ci-dessous.",
      },
    },
  ],
};
