/**
 * Golden path (IMPROVEMENT_PLAN 3.4a): register → login → create project →
 * create task → drag a card across a kanban column. Everything happens through
 * the real UI against the live compose stack; the user self-provisions with a
 * unique suffix so repeated runs never collide.
 */
import { expect, test } from "@playwright/test";
import {
  boardColumn,
  dragCardMouse,
  loginViaUi,
  makeUser,
  paceAuthCall,
  waitForNextAuthWindow,
} from "./helpers";

test("register → login → project → task → kanban drag", async ({ page }) => {
  const user = makeUser("gold");
  const projectName = `E2E Golden ${user.username}`;
  const taskTitle = `E2E drag card ${user.username}`;

  // 1 · Register through the real form — the API returns a session, so the
  //     user lands straight on the dashboard.
  await page.goto("/register");
  await page.locator("#register-username").fill(user.username);
  await page.locator("#register-email").fill(user.email);
  await page.locator("#register-password").fill(user.password);
  await page.locator("#register-confirm").fill(user.password);
  await paceAuthCall(); // rate-limit budget for POST /api/auth/register
  const isRegisterPost = (response: {
    url: () => string;
    request: () => { method: () => string };
  }) => response.url().includes("/api/auth/register") && response.request().method() === "POST";
  const registerResponse = page.waitForResponse(isRegisterPost);
  await page.getByRole("button", { name: "Create account" }).click();
  if ((await registerResponse).status() === 429) {
    // Residual rate-limit overlap: wait out the server window, retry once.
    await waitForNextAuthWindow();
    await paceAuthCall();
    const retry = page.waitForResponse(isRegisterPost);
    await page.getByRole("button", { name: "Create account" }).click();
    await retry;
  }
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(
    page.getByRole("heading", { name: `Welcome back, ${user.username}` }),
  ).toBeVisible();

  // 2 · Sign out through the account menu, back to /login.
  await page.locator("header button[aria-haspopup='menu']").first().click();
  await paceAuthCall(); // rate-limit budget for POST /api/auth/logout
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);

  // 3 · Log back in with the credentials just registered.
  await loginViaUi(page, user);

  // 4 · Create a project from /projects.
  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).click();
  const projectDialog = page.getByRole("dialog", { name: "New project" });
  await expect(projectDialog).toBeVisible();
  await projectDialog.locator("#project-name").fill(projectName);
  await projectDialog.getByRole("button", { name: "Create project" }).click();
  await expect(projectDialog).toHaveCount(0);

  // The new project shows up in the list; its data-testid carries the id.
  const projectEntry = page
    .locator('[data-testid^="project-card-"], [data-testid^="project-row-"]')
    .filter({ hasText: projectName });
  await expect(projectEntry).toBeVisible();
  const testId = (await projectEntry.getAttribute("data-testid")) ?? "";
  const projectId = Number(testId.split("-").pop());
  expect(Number.isFinite(projectId)).toBeTruthy();

  // 5 · Open the project board.
  await page.goto(`/projects/${projectId}/board`);
  const todo = boardColumn(page, "To Do");
  await expect(todo).toBeVisible();

  // 6 · Create a task in the To Do column via the board's own form.
  await todo.getByRole("button", { name: "Add task" }).click();
  const taskDialog = page.getByRole("dialog", { name: "New task" });
  await expect(taskDialog).toBeVisible();
  await taskDialog.locator("#task-title").fill(taskTitle);
  await taskDialog.getByRole("button", { name: "Create task" }).click();
  await expect(taskDialog).toHaveCount(0);
  await expect(todo).toContainText(taskTitle);

  // 7 · Drag the card one column to the right (To Do → In Progress) with the
  //     mouse, and assert it actually lands in the target column.
  await dragCardMouse(page, taskTitle, "In Progress");
  await expect(boardColumn(page, "In Progress")).toContainText(taskTitle);
  await expect(boardColumn(page, "To Do")).not.toContainText(taskTitle);

  // 8 · The move was persisted server-side (PATCH /api/tasks/{id}/move):
  //     a full reload still shows the card in In Progress.
  await page.reload();
  await expect(boardColumn(page, "In Progress")).toContainText(taskTitle);
  await expect(boardColumn(page, "To Do")).not.toContainText(taskTitle);
});