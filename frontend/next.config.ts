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
    // Avatars point at arbitrary user-supplied hosts; they are rendered with
    // `unoptimized` so no image service is required at runtime.
    remotePatterns: [
      { protocol: "http", hostname: "**" },
      { protocol: "https", hostname: "**" },
    ],
  },
};

export default nextConfig;
