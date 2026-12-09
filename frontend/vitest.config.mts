import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";

// .mts keeps the config ESM (no CJS-load deprecation warning); __dirname is
// therefore unavailable and derived from import.meta.url.
const dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
    restoreMocks: true,
  },
  resolve: {
    alias: {
      "@": path.resolve(dirname, "src"),
    },
  },
});