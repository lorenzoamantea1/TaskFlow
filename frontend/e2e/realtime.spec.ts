/**
 * Two-session realtime golden path (IMPROVEMENT_PLAN 3.4c): user A moves a
 * task on the board while user B watches the same board in a second browser
 * context. B must see the card land in the new column *without reloading* —
 * i.e. the change arrives over the WebSocket and patches the live cache.
 */
import { expect, test } from "@playwright/test";
import {
  addMemberViaApi,
  boardColumn,
  createProjectViaApi,
  createTaskViaApi,
  dragCardMouse,
  loginViaUi,
  makeUser,
  registerViaApi,
  uniqueSuffix,
} from "./helpers";

test("a move in one context updates the other context's board live over WS", async ({
  browser,
  request,
}) => {
  // A owns the project, B is a member; one shared task in To Do.
  const userA = makeUser("rtA");
  const userB = makeUser("rtB");
  const sessionA = await registerViaApi(request, userA);
  await registerViaApi(request, userB);
  const projectName = `E2E Realtime ${uniqueSuffix()}`;
  const projectId = await createProjectViaApi(request, sessionA.access_token, projectName);
  const taskTitle = `E2E live card ${uniqueSuffix()}`;
  await createTaskViaApi(request, sessionA.access_token, projectId, taskTitle, "todo");
  await addMemberViaApi(request, sessionA.access_token, projectId, userB.email);

  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  try {
    await loginViaUi(pageA, userA);
    await loginViaUi(pageB, userB);
    await pageA.goto(`/projects/${projectId}/board`);
    await pageB.goto(`/projects/${projectId}/board`);

    // Both boards render the card in To Do, and B's websocket is connected
    // before anything moves.
    await expect(boardColumn(pageA, "To Do")).toContainText(taskTitle);
    await expect(boardColumn(pageB, "To Do")).toContainText(taskTitle);
    await expect(pageB.locator('[title="Live updates connected"]')).toBeVisible();

    // A drags the card one column right (To Do → In Progress).
    await dragCardMouse(pageA, taskTitle, "In Progress");
    await expect(boardColumn(pageA, "In Progress")).toContainText(taskTitle);

    // B sees the move land without any navigation or reload of their own.
    await expect(boardColumn(pageB, "In Progress")).toContainText(taskTitle, {
      timeout: 20_000,
    });
    await expect(boardColumn(pageB, "To Do")).not.toContainText(taskTitle);
    expect(new URL(pageB.url()).pathname).toBe(`/projects/${projectId}/board`);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});