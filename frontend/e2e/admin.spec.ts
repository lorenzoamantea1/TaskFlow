import { expect, test } from "@playwright/test";
import { loginViaUi, makeUser, registerViaApi } from "./helpers";

// The platform admin is seeded by the API on first boot (app.main.lifespan);
// the credentials are the config defaults unless the deployment overrides
// them (ADMIN_EMAIL / ADMIN_PASSWORD in the backend env).
const ADMIN = {
  email: process.env.E2E_ADMIN_EMAIL ?? "admin@taskflow.local",
  username: process.env.E2E_ADMIN_USERNAME ?? "admin",
  password: process.env.E2E_ADMIN_PASSWORD ?? "taskflow-admin",
};

test("admin dashboard: directory controls flip the admin flag", async ({ page, request }) => {
  const member = makeUser("adminctl");
  await registerViaApi(request, member);

  await loginViaUi(page, ADMIN);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admin" })).toBeVisible();

  // The directory finds the account by name, and the row offers the control.
  await page.fill("#admin-user-search", member.username);
  const row = page.getByRole("row").filter({ hasText: member.username });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Make admin" }).click();
  await expect(row.getByText("Admin", { exact: true })).toBeVisible();

  // …and back down: the demote control appears on the promoted row.
  await row.getByRole("button", { name: "Demote" }).click();
  await row.getByRole("button", { name: "Make admin" }).click();
  await expect(row.getByText("Admin", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Demote" }).click();
  await expect(row.getByRole("button", { name: "Make admin" })).toBeVisible();
});

test("admin route bounces non-admins to the dashboard", async ({ page, request }) => {
  const member = makeUser("adminbounce");
  await registerViaApi(request, member);
  await loginViaUi(page, member);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/dashboard$/);
});