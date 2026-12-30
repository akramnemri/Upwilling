import { traverseFields, type Plugin } from "payload";

const DAY = "dd/MM/yyyy";
const DAY_AND_TIME = `${DAY} HH:mm`;

/**
 * Payload's date fields are in American order, whatever the admin's language and `dateFormat`: 1 February reads
 * « 02/01/2027 ». Gives every date field a French format, except where it sets its own. Must be the last plugin, to also see the
 * fields the others add.
 */
export const frenchDateFields: Plugin = (config) => {
  for (const { fields } of [...(config.collections ?? []), ...(config.globals ?? [])]) {
    traverseFields({
      config,
      fields,
      callback: ({ field }) => {
        if (field.type !== "date") {
          return;
        }
        const date = field.admin?.date;
        const appearance = date?.pickerAppearance ?? "default";
        if (appearance === "timeOnly" || appearance === "monthOnly") {
          return;
        }
        const displayFormat = appearance === "dayAndTime" ? DAY_AND_TIME : DAY;
        field.admin = {
          ...field.admin,
          date: {
            displayFormat,
            timeFormat: "HH:mm",
            ...date,
            // The heading of the calendar's list of times, in English otherwise.
            overrides: { timeCaption: "Heure", ...date?.overrides },
          } as NonNullable<typeof date>,
        };
      },
    });
  }
  return config;
};
