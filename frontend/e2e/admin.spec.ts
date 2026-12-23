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

  // Every assertion re-loads the page first: a refetch that lands out of
  // order can briefly show the previous state, and the point of this spec
  // is the server-side flip, not the client's convergence window.
  const openDirectory = async () => {
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Admin" })).toBeVisible();
    await page.fill("#admin-user-search", member.username);
    const row = page.getByRole("row").filter({ hasText: member.username });
    await expect(row).toBeVisible();
    return row;
  };

  // The directory finds the account by name, and the row offers the control.
  let row = await openDirectory();
  await row.getByRole("button", { name: "Make admin" }).click();
  row = await openDirectory();
  await expect(row.getByText("Admin", { exact: true })).toBeVisible();

  // …and back down: the demote control appears on the promoted row.
  await row.getByRole("button", { name: "Demote" }).click();
  row = await openDirectory();
  await expect(row.getByRole("button", { name: "Make admin" })).toBeVisible();

  await row.getByRole("button", { name: "Make admin" }).click();
  row = await openDirectory();
  await expect(row.getByText("Admin", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Demote" }).click();
  row = await openDirectory();
  await expect(row.getByRole("button", { name: "Make admin" })).toBeVisible();
});

test("admin utilities: close, reopen and delete an account", async ({ page, request }) => {
  const member = makeUser("adminutil");
  await registerViaApi(request, member);

  await loginViaUi(page, ADMIN);
  const openDirectory = async () => {
    await page.goto("/admin");
    await page.fill("#admin-user-search", member.username);
    const row = page.getByRole("row").filter({ hasText: member.username });
    await expect(row).toBeVisible();
    return row;
  };

  // Close: the row carries the Closed badge and the door shuts for real.
  let row = await openDirectory();
  await row.getByRole("button", { name: `Actions for ${member.username}` }).click();
  await page.getByRole("menuitem", { name: "Close account" }).click();
  row = await openDirectory();
  await expect(row.getByText("Closed", { exact: true })).toBeVisible();

  // Reopen puts the badge back.
  await row.getByRole("button", { name: `Actions for ${member.username}` }).click();
  await page.getByRole("menuitem", { name: "Reopen account" }).click();
  row = await openDirectory();
  await expect(row.getByText("Closed", { exact: true })).toHaveCount(0);

  // Delete goes through the confirm dialog and removes the row. The empty
  // state quotes the filter, so the row itself is gone but the table keeps
  // one placeholder row — assert on the control and the placeholder after
  // a fresh load (same out-of-order refetch reasoning as above).
  await row.getByRole("button", { name: `Actions for ${member.username}` }).click();
  await page.getByRole("menuitem", { name: "Delete account…" }).click();
  await page.getByRole("button", { name: "Delete account" }).click();
  await page.goto("/admin");
  await page.fill("#admin-user-search", member.username);
  await expect(
    page.getByRole("button", { name: `Actions for ${member.username}` }),
  ).toHaveCount(0);
  await expect(page.getByText(/No accounts match/)).toBeVisible();
});

test("admin route bounces non-admins to the dashboard", async ({ page, request }) => {
  const member = makeUser("adminbounce");
  await registerViaApi(request, member);
  await loginViaUi(page, member);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/dashboard$/);
});