import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "next-env.d.ts",
    // Playwright (e2e) artifacts — can appear in-tree on dev machines with
    // read-only home caches (docs/TESTING.md §3.1).
    "test-results/**",
    "playwright-report/**",
    "blob-report/**",
    ".ms-playwright/**",
  ]),
]);

export default eslintConfig;
