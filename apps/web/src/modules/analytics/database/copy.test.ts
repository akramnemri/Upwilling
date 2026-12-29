import { readFileSync } from "node:fs";

import type { Payload } from "payload";
import { describe, expect, it } from "vitest";

import { analyticsDatabaseUrl, copyForAnalysts } from "./copy";
import { copiedMonths } from "./source";
import { columnsOf, COPY_TABLE_NAMES } from "./tables";

const address = "postgres://analytics_writer@postgres:5432/analytics";

describe("analyticsDatabaseUrl", () => {
  it("is null without an address: nothing is copied", async () => {
    expect(analyticsDatabaseUrl({})).toBeNull();
    expect(await copyForAnalysts({} as Payload, { url: null })).toBe(0);
  });

  it("puts the password in, whatever its characters", () => {
    const url = analyticsDatabaseUrl({
      ANALYTICS_DATABASE_URL: address,
      ANALYTICS_DATABASE_PASSWORD: "a/b@c%d",
    });
    expect(decodeURIComponent(new URL(url ?? "").password)).toBe("a/b@c%d");
  });

  it("refuses an address without a password rather than trying the application's", () => {
    expect(() => analyticsDatabaseUrl({ ANALYTICS_DATABASE_URL: address })).toThrow("no password");
  });
});

describe("copiedMonths", () => {
  it("waits a few days before a finished month is copied", () => {
    const last = (day: string) => copiedMonths(new Date(`${day}T10:00:00Z`)).lastFinished;
    expect(last("2027-06-03")).toBe("2027-04-01");
    expect(last("2027-06-06")).toBe("2027-05-01");
  });

  it("covers what is kept, thirteen months with this one", () => {
    const months = copiedMonths(new Date("2027-06-20T10:00:00Z"));
    expect(months).toEqual({
      first: "2026-06-01",
      lastFinished: "2027-05-01",
      current: "2027-06-01",
    });
  });
});

describe("the analyst's guide", () => {
  const guide = readFileSync(
    new URL("../../../../../../docs/modules/analytics-database.md", import.meta.url),
    "utf8",
  );

  it.each(COPY_TABLE_NAMES)("explains %s and each of its columns", (table) => {
    const section = guide.split(`### \`${table}\``)[1]?.split("\n### ")[0] ?? "";
    for (const [column] of columnsOf(table)) {
      expect(section).toContain(`\`${column}\``);
    }
  });
});
