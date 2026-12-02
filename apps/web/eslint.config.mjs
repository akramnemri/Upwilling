import { nextConfig } from "@upwilling/config/eslint/next";

import designTokenRules from "./eslint.design-tokens.mjs";

const config = [
  ...nextConfig,
  ...designTokenRules,
  {
    // Payload writes every migration with the same signature, `({ db, payload, req })`: unused arguments are
    // fine there. Its value imports of types are not: they crash under ESM (the tests, the migrate bundle), so
    // `consistent-type-imports` stays on and `pnpm lint --fix` corrects a new migration (Task 3.2).
    files: ["src/migrations/**/*.ts"],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { args: "none" }],
    },
  },
];

export default config;
