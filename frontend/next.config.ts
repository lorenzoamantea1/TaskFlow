import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // partialPrefetching REQUIRES cacheComponents on Next 16 — the production
  // build fails without it. Keep the two together.
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
    // Avatars point at arbitrary user-supplied hosts and render with
    // `unoptimized`; the MCP brand marks are plain <img>. Nothing in the
    // app goes through the optimizer, so the allowlist stays empty: the
    // /_next/image egress primitive (pentest 2026-12-22 F2) then answers
    // foreign URLs with 400 and no in-app image depends on it.
    remotePatterns: [],
  },
};

export default nextConfig;
