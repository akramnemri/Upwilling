import type { Config, DateField, Field } from "payload";
import { describe, expect, it } from "vitest";

import { frenchDateFields } from "./french-date-fields";

const day = (): DateField => ({ name: "day", type: "date" });
const moment = (): DateField => ({
  name: "moment",
  type: "date",
  admin: { description: "Aide", date: { pickerAppearance: "dayAndTime", timeIntervals: 15 } },
});

async function apply(...fields: Field[]) {
  await frenchDateFields({ collections: [{ slug: "things", fields }] } as unknown as Config);
}

describe("frenchDateFields", () => {
  it("puts the day before the month, and the time on 24 hours", async () => {
    const [plain, precise] = [day(), moment()];
    await apply(plain, precise);
    expect(plain.admin?.date?.displayFormat).toBe("dd/MM/yyyy");
    expect(precise.admin).toEqual({
      description: "Aide",
      date: {
        pickerAppearance: "dayAndTime",
        timeIntervals: 15,
        displayFormat: "dd/MM/yyyy HH:mm",
        timeFormat: "HH:mm",
        overrides: { timeCaption: "Heure" },
      },
    });
  });

  it("leaves a field its own format", async () => {
    const own = day();
    own.admin = { date: { pickerAppearance: "dayOnly", displayFormat: "d MMMM yyyy" } };
    await apply(own);
    expect(own.admin.date?.displayFormat).toBe("d MMMM yyyy");
  });

  it("reaches the fields inside groups, lists, tabs and blocks", async () => {
    const inside = [day(), day(), day(), day()] as const;
    await apply(
      { name: "group", type: "group", fields: [inside[0]] },
      { name: "list", type: "array", fields: [inside[1]] },
      { type: "tabs", tabs: [{ label: "Onglet", fields: [inside[2]] }] },
      { name: "content", type: "blocks", blocks: [{ slug: "block", fields: [inside[3]] }] },
    );
    expect(inside.map(({ admin }) => admin?.date?.displayFormat)).toEqual(
      inside.map(() => "dd/MM/yyyy"),
    );
  });
});
