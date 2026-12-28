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
    min: 1,
    admin: {
      position: "sidebar",
      step: 1,
      description:
        "Du plus petit au plus grand. Laissez vide à la création pour l’ajouter à la fin.",
    },
    hooks: {
      // A copy goes last, like anything new.
      beforeDuplicate: [() => null],
    },
  };
}

/** Ties keep the order of creation. */
export const BY_POSITION = ["position", "id"];
