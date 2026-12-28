import { fileURLToPath } from "node:url";

import { withPayload } from "@payloadcms/next/withPayload";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Workspace packages are shipped as TypeScript source and compiled by Next.js.
  transpilePackages: ["@upwilling/design-system"],
  poweredByHeader: false,
  reactStrictMode: true,
  // Self-contained server (`.next/standalone`) for the Docker image: no `pnpm install` at runtime.
  output: "standalone",
  // Trace from the monorepo root so workspace packages and pnpm's hoisted store are copied too.
  outputFileTracingRoot: fileURLToPath(new URL("../..", import.meta.url)),
  experimental: {
    // Two root layouts since Task 3.1 (public sites and Payload's admin): unmatched URLs need one
    // 404 page of their own (src/app/global-not-found.tsx).
    globalNotFound: true,
  },
};

// Payload's Next.js integration (Task 3.1). `devBundleServerPackages: false` as in Payload's template:
// faster `next dev`, no effect on production builds.
const withAdmin = withPayload(nextConfig, { devBundleServerPackages: false });

export default {
  ...withAdmin,
  // Payload asks every visitor's browser for its light or dark preference, for the admin's theme. `Critical-CH` makes the
  // browser ask for the page a second time: on the public sites, a slower first visit for nothing (Task 5.9).
  headers: async () =>
    ((await withAdmin.headers?.()) ?? []).map((rule) =>
      rule.source === "/:path*" ? { ...rule, source: "/admin/:path*" } : rule,
    ),
} satisfies NextConfig;
