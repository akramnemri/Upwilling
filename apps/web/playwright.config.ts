import { defineConfig, devices } from "@playwright/test";

import { E2E_PORT } from "./tests/e2e/hosts";

const isCI = process.env.CI !== undefined && process.env.CI !== "";

/**
 * End-to-end tests run against the production build (`next start`), not the dev server, so they see
 * what a container serves. Turbo builds first (`pnpm e2e` depends on `build`).
 * Port 3100 keeps them clear of a `pnpm dev` server on 3000.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  // `list` for readable terminal output; the HTML report (with traces) is for digging into failures.
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm exec next start --port ${E2E_PORT}`,
    // /api/health answers on any host, so readiness does not depend on *.localhost resolution in Node.
    url: `http://localhost:${E2E_PORT}/api/health`,
    reuseExistingServer: !isCI,
    timeout: 60_000,
    env: {
      DEPLOY_ENV: "local",
      LOG_LEVEL: "warn",
      // Site pages read the seeded test database (Task 3.2): local PostgreSQL or CI's service container,
      // same local-only credentials (infra/local/compose.yaml); no password in the URL.
      DATABASE_URL: "postgres://app@127.0.0.1:55432/app_test",
      PGPASSWORD: "app-local-only",
      PAYLOAD_SECRET: "e2e-tests-only-not-a-real-secret-0000000",
      // Links in account emails point at this server (Task 3.4b).
      SITE_URL_UPWILLING: `http://upwilling.localhost:${E2E_PORT}`,
      SITE_URL_CAREERBOOST: `http://careerboost.localhost:${E2E_PORT}`,
      ADMIN_URL: `http://admin.localhost:${E2E_PORT}`,
    },
    stdout: "ignore",
    stderr: "pipe",
  },
});
