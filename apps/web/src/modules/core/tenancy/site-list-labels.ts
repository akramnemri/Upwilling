import type { Field, Plugin } from "payload";

/**
 * French labels for the site list the multi-tenant plugin adds to accounts (Task 3.3). The plugin has no label
 * option for that field, so the admin showed « Tenants » and « Ce champ n'a pas de Tenants ». Runs after the
 * plugin and only relabels: names, access and database columns stay the plugin's.
 */
export const frenchSiteListLabels =
  (usersSlug: string): Plugin =>
  (config) => ({
    ...config,
    collections: (config.collections ?? []).map((collection) =>
      collection.slug === usersSlug
        ? { ...collection, fields: collection.fields.map(relabel) }
        : collection,
    ),
  });

function relabel(field: Field): Field {
  if (field.type !== "array" || field.name !== "tenants") {
    return field;
  }
  return {
    ...field,
    label: "Sites",
    labels: { singular: "Site", plural: "Sites" },
    admin: {
      ...field.admin,
      description:
        "Sites sur lesquels ce compte travaille (rôle « Équipe »), avec son niveau sur chacun.",
    },
    fields: field.fields.map((row) =>
      row.type === "relationship" && row.name === "tenant" ? { ...row, label: "Site" } : row,
    ),
  };
}
