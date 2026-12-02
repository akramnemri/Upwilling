import type { CollectionConfig } from "payload";

import { isAuthenticated, nobody } from "../access";
import { TENANT_SLUGS } from "../tenancy/hosts";

/**
 * The two sites (01_ARCHITECTURE.md §6, Task 3.2). Created by a migration in every environment, never from
 * the admin: a tenant is a site with its own hosts, legal entity and settings, not something an editor adds.
 * The slug links a tenant to its hosts (core `resolveHost`) and never changes.
 */
export const Tenants: CollectionConfig = {
  slug: "tenants",
  labels: { singular: "Site", plural: "Sites" },
  admin: {
    useAsTitle: "name",
    description: "Les deux sites servis par l'application. Ils sont créés par l'équipe technique.",
  },
  access: {
    // The multi-tenant plugin narrows reads and updates to the user's own sites.
    read: isAuthenticated,
    update: isAuthenticated,
    create: nobody,
    delete: nobody,
  },
  fields: [
    {
      name: "name",
      label: "Nom",
      type: "text",
      required: true,
    },
    {
      name: "slug",
      label: "Identifiant",
      type: "select",
      options: [...TENANT_SLUGS],
      required: true,
      unique: true,
      // Set once by the migration; changing it would detach the site from its hosts.
      access: { update: () => false },
      admin: { readOnly: true },
    },
  ],
};
