import {
  APIError,
  ValidationError,
  type CollectionBeforeOperationHook,
  type CollectionConfig,
} from "payload";

import { getEnv } from "../../../lib/env";
import { hiddenFromNonStaff } from "../../core";
import { documentsManager, publicOrDocumentsManager, refuseOtherSites } from "../access";
import {
  DOCUMENT_CATEGORIES,
  documentFileProblem,
  documentStorageProblem,
  PDF_MIME_TYPE,
} from "../definitions";

/** Before anything is written: the file must be a PDF of a reasonable size, and there must be a place to keep it. */
const checkFile: CollectionBeforeOperationHook = ({ args, req }) => {
  const file = req.file;
  if (file === undefined) {
    return args;
  }
  const storageProblem = documentStorageProblem(getEnv().DEPLOY_ENV);
  if (storageProblem !== null) {
    throw new APIError(storageProblem, 503, undefined, true);
  }
  const problem = documentFileProblem(file);
  if (problem !== null) {
    throw new ValidationError({
      collection: "documents",
      errors: [{ path: "file", message: problem }],
    });
  }
  // The browser's word for the type is not trusted: the content was just checked.
  req.file = { ...file, mimetype: PDF_MIME_TYPE };
  return args;
};

/**
 * Official documents of the association (Task 5.7, CB-08; ADR-029). Private unless the box is ticked. Their files are
 * in a folder of their own (DOCUMENTS_DIR), never with the public media, and every download is checked against this
 * collection. No drafts or versions: an old file or an old title must not survive a change.
 */
export const OfficialDocuments: CollectionConfig = {
  slug: "documents",
  labels: { singular: "Document officiel", plural: "Documents officiels" },
  // A copy would duplicate a private file.
  disableDuplicate: true,
  admin: {
    hidden: hiddenFromNonStaff,
    useAsTitle: "title",
    defaultColumns: ["title", "category", "documentDate", "isPublic"],
    description:
      "Documents de l’association, en PDF (8 Mo au maximum). Un document reste privé tant que « Visible sur le site » n’est pas coché.",
  },
  defaultSort: "-documentDate",
  access: {
    read: publicOrDocumentsManager,
    create: documentsManager,
    update: documentsManager,
    delete: documentsManager,
  },
  hooks: {
    beforeOperation: [checkFile],
    beforeValidate: [refuseOtherSites],
  },
  upload: {
    // Payload checks the content too, including the end of the file.
    mimeTypes: [PDF_MIME_TYPE],
    // Files come from the person's computer: the server never fetches an address for them.
    pasteURL: false,
    bulkUpload: false,
    crop: false,
    focalPoint: false,
    // Downloads from the admin: no browser, proxy or CDN keeps a copy.
    modifyResponseHeaders: ({ headers }) => {
      headers.set("Cache-Control", "private, no-store");
      headers.set("X-Content-Type-Options", "nosniff");
      return headers;
    },
  },
  fields: [
    {
      name: "title",
      label: "Titre",
      type: "text",
      required: true,
      localized: true,
      maxLength: 150,
      admin: { description: "Tel qu’affiché dans la liste, par exemple « Statuts 2027 »." },
    },
    {
      name: "category",
      label: "Catégorie",
      type: "select",
      required: true,
      options: [...DOCUMENT_CATEGORIES],
    },
    {
      name: "documentDate",
      label: "Date du document",
      type: "date",
      required: true,
      admin: {
        date: { pickerAppearance: "dayOnly", displayFormat: "dd/MM/yyyy" },
        description: "Affichée dans la liste, où les plus récents viennent d’abord.",
      },
    },
    {
      name: "isPublic",
      label: "Visible sur le site",
      type: "checkbox",
      required: true,
      defaultValue: false,
      index: true,
      admin: {
        position: "sidebar",
        description:
          "Coché : tout le monde peut lire et télécharger ce document. Décoché : il disparaît du site aussitôt, " +
          "mais les copies déjà téléchargées restent chez ceux qui les ont.",
      },
    },
  ],
};
