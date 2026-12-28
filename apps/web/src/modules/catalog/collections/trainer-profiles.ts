import type { CollectionConfig } from "payload";

import { hiddenFromNonStaff } from "../../core";
import {
  rememberLiveBeforeChange,
  revalidateAfterChange,
  revalidateAfterDelete,
} from "../../core/payload";
import { catalogStaff, publishedOrCatalogStaff, refuseOtherSites } from "../access";
import { simpleTextEditor, slugField } from "./fields";

/**
 * What the public reads about a trainer (Task 6.1; AC-22). Deliberately apart from the login accounts (`users`,
 * role `trainer`): no link to an account and no contact detail, so nothing private can be published by mistake.
 * EVERY FIELD HERE IS PUBLIC once the profile is published: never add an email address, a phone number, a contract
 * or a qualification document (AC-25 has its own private storage).
 */
export const TrainerProfiles: CollectionConfig = {
  slug: "trainer-profiles",
  labels: { singular: "Profil de formateur", plural: "Profils des formateurs" },
  admin: {
    group: "Catalogue",
    hidden: hiddenFromNonStaff,
    useAsTitle: "name",
    defaultColumns: ["name", "headline", "_status", "updatedAt"],
    description:
      "Présentation publique des formateurs. Tout ce qui est écrit ici devient visible par tous après « Publier » : " +
      "n’y mettez ni adresse e-mail, ni téléphone, ni information privée, et publiez avec l’accord de la personne.",
  },
  versions: { drafts: true },
  access: {
    read: publishedOrCatalogStaff,
    create: catalogStaff("editor"),
    update: catalogStaff("editor"),
    delete: catalogStaff("manager"),
    readVersions: catalogStaff("editor"),
  },
  hooks: {
    beforeValidate: [refuseOtherSites],
    beforeChange: [rememberLiveBeforeChange("trainer-profiles")],
    afterChange: [revalidateAfterChange("trainer-profiles")],
    afterDelete: [revalidateAfterDelete("trainer-profiles")],
  },
  indexes: [{ fields: ["tenant", "slug"], unique: true }],
  fields: [
    {
      name: "name",
      label: "Nom affiché",
      type: "text",
      required: true,
      admin: { description: "Le nom tel que les visiteurs le liront." },
    },
    slugField("Fin de l’adresse de la page, après « /formateurs/ », par exemple « prenom-nom »."),
    {
      name: "headline",
      label: "Spécialité",
      type: "text",
      required: true,
      localized: true,
      maxLength: 120,
      admin: { description: "Une ligne sous le nom, par exemple « Formateur Linux embarqué »." },
    },
    {
      name: "expertise",
      label: "Compétences",
      type: "text",
      hasMany: true,
      maxRows: 12,
      admin: {
        description: "Mots-clés affichés en étiquettes. Validez chacun avec la touche Entrée.",
      },
    },
    {
      name: "bio",
      label: "Présentation",
      type: "richText",
      required: true,
      localized: true,
      editor: simpleTextEditor,
      admin: { description: "Parcours et expérience, sans coordonnées ni information privée." },
    },
  ],
};
