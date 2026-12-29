import type { NumberField, TextField } from "payload";

export const ADMIN_GROUP = "Formation en ligne";

export const titleField: TextField = {
  name: "title",
  label: "Titre",
  type: "text",
  required: true,
  localized: true,
  maxLength: 150,
};

/**
 * A plain number, not Payload's drag-and-drop order (ADR-033): that one computes the new place from the live versions,
 * while the order prepared here is a draft until the course is published.
 */
export function positionField(place: string): NumberField {
  return {
    name: "position",
    label: `Ordre dans ${place}`,
    type: "number",
    // Zero, not one: a decimal such as 0.5 puts something before the first one.
    min: 0,
    admin: {
      position: "sidebar",
      step: 1,
      description:
        "Du plus petit au plus grand, décimales permises : 0,5 passe avant 1, et 1,5 entre 1 et 2. Laissez vide à la création pour l’ajouter à la fin.",
    },
    hooks: {
      // A copy goes last, like anything new.
      beforeDuplicate: [() => null],
    },
  };
}

/** The modules of a course and the lessons of a module: nothing to add while the person may not change them. */
export const partsList = { Field: "/modules/lms/components/PartsList#PartsList" };

/**
 * Ties keep the order of creation. Not the `defaultSort` of modules and lessons: Payload also applies that one to « Versions »,
 * where the latest must come first.
 */
export const BY_POSITION = ["position", "id"];
