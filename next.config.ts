import type { NextConfig } from "next";

import { API_BASE } from "./lib/config";
import { PAGE_REDIRECTS } from "./lib/moved-pages";
import { securityHeaders } from "./lib/security-headers";

const nextConfig: NextConfig = {
  // The shared components ship as TypeScript source; Next compiles them like our own.
  transpilePackages: ["@317/ui-common"],
  // Otherwise `next dev` appends its own block to CLAUDE.md whenever it sees an
  // AI agent running it, leaving a stray diff in every session.
  agentRules: false,
  // `radix-ui` (the single consolidated package shadcn/ui imports from) has
  // hundreds of named exports; without this every page bundles the whole
  // package. lucide-react is already in Next's built-in default list.
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders(API_BASE, process.env.NODE_ENV !== "production") }];
  },
  // Keep old bookmarks and links working: see lib/moved-pages.ts.
  async redirects() {
    return PAGE_REDIRECTS;
  },
  experimental: {
    optimizePackageImports: ["radix-ui"],
  },
};

export default nextConfig;
