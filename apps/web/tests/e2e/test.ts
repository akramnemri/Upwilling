import { randomInt } from "node:crypto";

import { test as base } from "@playwright/test";

/**
 * Playwright's `test`, with a visitor address of its own for each run of a test, as if Caddy had set it (X-Real-IP). To use in
 * every file that logs in or sends a form: the limits are counted by address (`core/rate-limit`), and the whole suite would
 * share one. It covers `page`, `request`, `browser.newContext()` and `playwright.request.newContext()`.
 */
export const test = base.extend({
  // Playwright reads the destructuring of the first argument, empty or not.
  // eslint-disable-next-line no-empty-pattern
  extraHTTPHeaders: async ({}, provide) => {
    await provide({
      "x-real-ip": `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`,
    });
  },
});
