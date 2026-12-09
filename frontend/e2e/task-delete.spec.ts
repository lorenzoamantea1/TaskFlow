/**
 * Delete-redirect golden path (IMPROVEMENT_PLAN 3.4b): deleting a task from
 * its detail page must redirect to the *project* page — not the "Project
 * unavailable" error screen (the dead end IMPROVEMENT_PLAN 1.2 described).
 */
import { expect, test } from "@playwright/test";
import {
  createProjectViaApi,
  createTaskViaApi,
  loginViaUi,
  makeUser,
  registerViaApi,
  uniqueSuffix,
} from "./helpers";

test("task delete redirects to the project page, not an error screen", async ({
  page,
  request,
}) => {
  // Self-provision: user + project + task, all unique to this run.
  const user = makeUser("delete");
  const session = await registerViaApi(request, user);
  const projectName = `E2E Delete ${uniqueSuffix()}`;
  const projectId = await createProjectViaApi(request, session.access_token, projectName);
  const taskTitle = `E2E doomed card ${uniqueSuffix()}`;
  const taskId = await createTaskViaApi(
    request,
    session.access_token,
    projectId,
    taskTitle,
  );

  await loginViaUi(page, user);
  await page.goto(`/projects/${projectId}/tasks/${taskId}`);
  await expect(page.getByRole("heading", { name: taskTitle })).toBeVisible();

  // Delete through the UI: kebab menu → confirm dialog.
  await page.getByRole("button", { name: "Task actions" }).click();
  await page.getByRole("menuitem", { name: "Delete task" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText(`Delete “${taskTitle}”?`);
  await confirm.getByRole("button", { name: "Delete task" }).click();

  // Lands on the project page — URL, heading, and no error screen.
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}$`));
  await expect(page.getByRole("heading", { name: projectName })).toBeVisible();
  await expect(page.getByText("Project unavailable")).toHaveCount(0);

  // The deleted task is gone from the project's task list too.
  await expect(page.getByText(taskTitle)).toHaveCount(0);
});