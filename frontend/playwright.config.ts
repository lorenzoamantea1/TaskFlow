import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright config for the TaskFlow browser E2E suite (IMPROVEMENT_PLAN 3.4).
 *
 * The webServer block is intentionally NOT managed here: the specs run against
 * the docker compose stack (API on :8000, frontend on :3000), which is brought
 * up externally — `docker compose up -d --wait` from the repo root. See
 * docs/TESTING.md §4 for prerequisites and the CI job steps.
 */
const baseURL = process.env.E2E_BASE_URL || "http://localhost:3000";

export default defineConfig({
  testDir: "e2e",
  /* The auth rate limit is 10 req/min per client IP (backend config) and the
     realtime spec is timing-sensitive, so specs run serially on purpose. */
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"]],
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    /* Desktop viewport: the board is a horizontal 5-column layout that needs
       the lg: breakpoint (fixed 288px columns) to behave like real usage. */
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});