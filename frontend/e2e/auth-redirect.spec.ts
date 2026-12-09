/**
 * Auth redirect (IMPROVEMENT_PLAN 3.4e): an unauthenticated visit to a gated
 * route lands on /login instead of rendering a crash or an empty shell.
 */
import { expect, test } from "@playwright/test";

test("unauthenticated visit to /dashboard lands on /login", async ({ page }) => {
  // Fresh context: no persisted session at all.
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);

  // The login form is the thing on screen — no error boundary, no blank page.
  await expect(page.locator("#login-email")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("unauthenticated visit to the project board lands on /login", async ({ page }) => {
  await page.goto("/projects/424242/board");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator("#login-email")).toBeVisible();
});