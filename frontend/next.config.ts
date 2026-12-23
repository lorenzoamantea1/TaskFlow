import type { NextConfig } from "next";

// Pentest #364/#386: the frontend served no security headers at all. The
// CSP mirrors the backend's posture (frame-ancestors none, nosniff,
// no-referrer) plus what this app actually needs: inline scripts (Next
// runtime + the theme-init script), inline style attributes, and avatars
// from arbitrary user-supplied hosts (rendered unoptimized, plain <img>).
// connect-src is tight when the API/WS origins are baked at build time;
// left empty the bundle derives them from the browser hostname at runtime,
// which a static header cannot express — scheme wildcards then.
const API_ORIGIN = process.env.NEXT_PUBLIC_API_URL?.trim();
const WS_ORIGIN = process.env.NEXT_PUBLIC_WS_URL?.trim();
const CONNECT_SRC =
  API_ORIGIN && WS_ORIGIN
    ? `'self' ${new URL(API_ORIGIN).origin} ${new URL(WS_ORIGIN).origin}`
    : "'self' http: https: ws: wss:";
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: http: https:",
  "font-src 'self' data:",
  `connect-src ${CONNECT_SRC}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "content-security-policy", value: CSP },
          { key: "x-frame-options", value: "DENY" },
          { key: "x-content-type-options", value: "nosniff" },
          { key: "referrer-policy", value: "no-referrer" },
          { key: "permissions-policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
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
