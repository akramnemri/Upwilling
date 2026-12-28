import { type CollectionBeforeChangeHook, type CollectionConfig, ValidationError } from "payload";

import type { Redirect } from "../../../payload-types";
import { anyone, contentStaff, hiddenFromNonStaff, siteRole } from "../../core";
import { revalidateRedirectsAfterChange, revalidateRedirectsAfterDelete } from "../../core/payload";
import {
  normalizeRedirectPath,
  redirectSourceProblem,
  redirectTargetPath,
  redirectTargetProblem,
} from "../redirect-rules";

const tenantIdOf = (tenant: Redirect["tenant"]): number | null =>
  typeof tenant === "object" ? (tenant?.id ?? null) : (tenant ?? null);

/**
 * One redirect per old address, and never a loop: a redirect may not lead to an address that is itself redirected,
 * so the last link of any circle is always refused. Counted as the system: only a yes/no answer about the editor's
 * own site leaves the hook.
 */
const refuseDuplicateOrLoop: CollectionBeforeChangeHook<Redirect> = async ({
  data,
  originalDoc,
  req,
}) => {
  const from = data.from ?? originalDoc?.from;
  const to = data.to ?? originalDoc?.to;
  const tenantId = tenantIdOf(data.tenant ?? originalDoc?.tenant);
  if (from === undefined || to === undefined || tenantId === null) {
    return data;
  }
  const refuse = (path: "from" | "to", message: string) => {
    throw new ValidationError({ collection: "redirects", errors: [{ message, path }] }, req.t);
  };
  const isRedirected = async (path: string): Promise<boolean> => {
    const { totalDocs } = await req.payload.count({
      collection: "redirects",
      where: {
        and: [
          { tenant: { equals: tenantId } },
          { from: { equals: path } },
          // When creating, Payload passes an empty original document.
          ...(originalDoc?.id === undefined ? [] : [{ id: { not_equals: originalDoc.id } }]),
        ],
      },
      overrideAccess: true,
      req,
    });
    return totalDocs > 0;
  };

  if (await isRedirected(from)) {
    refuse("from", "Cette ancienne adresse a déjà une redirection.");
  }
  const target = redirectTargetPath(to);
  if (target === from) {
    refuse("to", "La nouvelle adresse est la même que l'ancienne.");
  }
  if (target !== null && (await isRedirected(target))) {
    refuse("to", "Cette adresse est elle-même redirigée.");
  }
  return data;
};

/**
 * Old addresses of one site and where they lead now (Task 5.2, TR-06). They answer only where the site has no page:
 * publishing a page at an old address wins over its redirect.
 */
export const Redirects: CollectionConfig = {
  slug: "redirects",
  labels: { singular: "Redirection", plural: "Redirections" },
  admin: {
    hidden: hiddenFromNonStaff,
    useAsTitle: "from",
    defaultColumns: ["from", "to", "permanent", "updatedAt"],
    description:
      "Envoie les visiteurs d'une ancienne adresse vers la nouvelle, par exemple après avoir changé l'adresse " +
      "d'une page. Une page publiée à l'ancienne adresse passe avant la redirection.",
  },
  access: {
    // The site itself tells every visitor where an old address leads.
    read: anyone,
    create: contentStaff,
    update: siteRole("editor"),
    // As for pages: deleting is for managers.
    delete: siteRole("manager"),
  },
  hooks: {
    beforeChange: [refuseDuplicateOrLoop],
    afterChange: [revalidateRedirectsAfterChange],
    afterDelete: [revalidateRedirectsAfterDelete],
  },
  indexes: [{ fields: ["tenant", "from"], unique: true }],
  fields: [
    {
      name: "from",
      label: "Ancienne adresse",
      type: "text",
      required: true,
      admin: { description: "Ce qui suit le nom du site, par exemple « /ancienne-page »." },
      validate: (value: unknown) => redirectSourceProblem(value) ?? true,
      // Stored in the form requests are compared with. An invalid value is left for the validation to refuse.
      hooks: {
        beforeValidate: [
          ({ value }: { value?: unknown }) => {
            const typed = typeof value === "string" ? value.trim() : value;
            return normalizeRedirectPath(typed) ?? typed;
          },
        ],
      },
    },
    {
      name: "to",
      label: "Nouvelle adresse",
      type: "text",
      required: true,
      admin: {
        description: "Une page du site (« /a-propos ») ou une adresse complète (« https://… »).",
      },
      validate: (value: unknown) => redirectTargetProblem(value) ?? true,
    },
    {
      name: "permanent",
      label: "Changement définitif",
      type: "checkbox",
      defaultValue: true,
      admin: {
        description:
          "Conseillé : les moteurs de recherche retiennent la nouvelle adresse, et les navigateurs aussi. " +
          "Décochez pour un changement provisoire.",
      },
    },
  ],
};
