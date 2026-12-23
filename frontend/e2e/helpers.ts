/**
 * Shared helpers for the TaskFlow E2E suite (IMPROVEMENT_PLAN 3.4).
 *
 * Specs self-provision their users/projects/tasks with unique suffixes so the
 * suite can run repeatedly against a live stack without seeding. Golden-path
 * interactions go through the UI; auxiliary provisioning (second user, extra
 * tasks) uses the public REST API for speed.
 */
import { expect, type APIRequestContext, type Page } from "@playwright/test";

/** Backend origin. The frontend derives it from the browser hostname, so the
 *  compose stack serves it on :8000 next to the frontend on :3000. */
export const API_BASE = process.env.E2E_API_URL || "http://localhost:8000";

/** Valid per frontend validation (>= 8 chars) and per backend rules. */
export const PASSWORD = "Sup3rSecret!";

export interface E2EUser {
  email: string;
  username: string;
  password: string;
}

/**
 * Client-side pacing for the backend auth rate limit: `RATE_LIMIT_AUTH_PER_MIN`
 * (default 10) counts every `POST /api/auth*` per client IP in a fixed 60 s
 * window, and the whole suite makes ~15 such calls (register/login/logout/
 * refresh across specs). Without pacing, the tail of the suite gets 429s.
 *
 * We keep two calls of headroom under the server limit per window and sleep
 * until the window rolls when the budget runs out. Every auth call site —
 * direct API provisioning, UI form submits, and the app's own implicit
 * refresh — must pass through this gate first.
 */
const AUTH_BUDGET = 8;
const AUTH_WINDOW_MS = 60_000;
let authWindowStartedAt = 0;
let authCallsInWindow = 0;

export async function paceAuthCall(): Promise<void> {
  const now = Date.now();
  if (now - authWindowStartedAt >= AUTH_WINDOW_MS) {
    authWindowStartedAt = now;
    authCallsInWindow = 0;
  }
  if (authCallsInWindow >= AUTH_BUDGET) {
    const waitMs = AUTH_WINDOW_MS - (now - authWindowStartedAt) + 500;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    authWindowStartedAt = Date.now();
    authCallsInWindow = 0;
  }
  authCallsInWindow += 1;
}

/**
 * Backstop for residual rate-limit overlaps (e.g. two suite runs back-to-back
 * against the same stack): the backend counts `POST /api/auth*` in fixed
 * epoch-aligned 60 s windows, so sleep until the current window rolls over.
 */
export async function waitForNextAuthWindow(): Promise<void> {
  const msToNextWindow = 60_000 - (Date.now() % 60_000);
  await new Promise((resolve) => setTimeout(resolve, msToNextWindow + 250));
}

/** Unique-per-run suffix: timestamp base36 + randomness. */
export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function makeUser(label: string): E2EUser {
  const suffix = uniqueSuffix();
  return {
    email: `e2e-${label}-${suffix}@taskflow.test`,
    username: `e2e_${label}_${suffix}`.slice(0, 40),
    password: PASSWORD,
  };
}

/** Registers a user straight through the API; returns the auth session. */
export async function registerViaApi(
  request: APIRequestContext,
  user: E2EUser,
): Promise<{ access_token: string; refresh_token: string; user: { id: number } }> {
  await paceAuthCall();
  let response = await request.post(`${API_BASE}/api/auth/register`, {
    data: { email: user.email, username: user.username, password: user.password },
  });
  if (response.status() === 429) {
    // Residual overlap with a previous run: wait out the server window, retry once.
    await waitForNextAuthWindow();
    await paceAuthCall();
    response = await request.post(`${API_BASE}/api/auth/register`, {
      data: { email: user.email, username: user.username, password: user.password },
    });
  }
  expect(response.ok(), `API register failed: ${await response.text()}`).toBeTruthy();
  return response.json();
}

/** Logs in through the real login form and waits for the dashboard. */
export async function loginViaUi(page: Page, user: E2EUser): Promise<void> {
  await page.goto("/login");
  await page.locator("#login-email").fill(user.email);
  await page.locator("#login-password").fill(user.password);
  await paceAuthCall();
  const isLoginPost = (response: { url: () => string; request: () => { method: () => string } }) =>
    response.url().includes("/api/auth/login") && response.request().method() === "POST";
  const loginResponse = page.waitForResponse(isLoginPost);
  await page.getByRole("button", { name: "Sign in" }).click();
  if ((await loginResponse).status() === 429) {
    // Residual rate-limit overlap: wait out the server window, retry once.
    await waitForNextAuthWindow();
    await paceAuthCall();
    const retry = page.waitForResponse(isLoginPost);
    await page.getByRole("button", { name: "Sign in" }).click();
    await retry;
  }
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

export async function createProjectViaApi(
  request: APIRequestContext,
  accessToken: string,
  name: string,
): Promise<number> {
  const response = await request.post(`${API_BASE}/api/projects`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: { name },
  });
  expect(response.ok(), `API create project failed: ${await response.text()}`).toBeTruthy();
  return (await response.json()).id as number;
}

export async function createTaskViaApi(
  request: APIRequestContext,
  accessToken: string,
  projectId: number,
  title: string,
  status = "todo",
): Promise<number> {
  // Contract: POST /api/tasks with project_id in the body (API_CONTRACT.md §tasks).
  const response = await request.post(`${API_BASE}/api/tasks`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: { project_id: projectId, title, status, priority: "medium" },
  });
  expect(response.ok(), `API create task failed: ${await response.text()}`).toBeTruthy();
  return (await response.json()).id as number;
}

/** Adds an existing user to a project (invite-by-email, API_CONTRACT §projects). */
export async function addMemberViaApi(
  request: APIRequestContext,
  accessToken: string,
  projectId: number,
  email: string,
  role = "member",
): Promise<void> {
  const response = await request.post(`${API_BASE}/api/projects/${projectId}/members`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: { email, role },
  });
  expect(response.ok(), `API add member failed: ${await response.text()}`).toBeTruthy();
}

/** One kanban column <section> on the board, matched by its exact title. */
export function boardColumn(page: Page, title: string) {
  return page
    .locator("section")
    .filter({ has: page.getByText(title, { exact: true }) });
}

/** A task card by visible title (cards carry data-testid="task-card-<id>"). */
export function taskCard(page: Page, title: string) {
  return page.locator('[data-testid^="task-card-"]').filter({ hasText: title });
}

/** The draggable wrapper around a card (carries the hello-pangea handle attrs). */
function dragHandle(page: Page, cardTitle: string) {
  return taskCard(page, cardTitle).locator("xpath=..");
}

/**
 * Mouse-drag a card from its current column into the target column, the way a
 * user would: press on the card, move in small trusted steps so
 * @hello-pangea/dnd picks up the drag, release over the target column body.
 */
export async function dragCardMouse(
  page: Page,
  cardTitle: string,
  targetColumnTitle: string,
): Promise<void> {
  const handle = dragHandle(page, cardTitle);
  await handle.scrollIntoViewIfNeeded();
  const from = await handle.boundingBox();
  if (!from) throw new Error(`no bounding box for card "${cardTitle}"`);

  const target = boardColumn(page, targetColumnTitle);
  await target.scrollIntoViewIfNeeded();
  const to = await target.boundingBox();
  if (!to) throw new Error(`no bounding box for column "${targetColumnTitle}"`);

  const startX = from.x + from.width / 2;
  const startY = from.y + Math.min(16, from.height / 2);
  // Aim below the column header, inside the drop area.
  const endX = to.x + to.width / 2;
  const endY = to.y + 140;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  // A few small moves first: the DnD sensor only engages after real movement.
  await page.mouse.move(startX + 8, startY + 12, { steps: 2 });
  await page.waitForTimeout(120);
  const steps = 14;
  for (let i = 1; i <= steps; i += 1) {
    await page.mouse.move(
      startX + ((endX - startX) * i) / steps,
      startY + ((endY - startY) * i) / steps,
    );
    await page.waitForTimeout(25);
  }
  await page.waitForTimeout(120);
  await page.mouse.up();
}

/**
 * Keyboard drag path (the one ui-review/kbd-dnd.mjs proved works headless):
 * focus the card handle, Space to lift, one ArrowRight per column to the
 * right, Space to drop.
 */
export async function dragCardKeyboard(
  page: Page,
  cardTitle: string,
  columnsRight = 1,
): Promise<void> {
  const handle = dragHandle(page, cardTitle);
  await handle.scrollIntoViewIfNeeded();
  await handle.focus();
  await page.keyboard.press("Space");
  await page.waitForTimeout(250);
  for (let i = 0; i < columnsRight; i += 1) {
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(250);
  }
  await page.keyboard.press("Space");
}

/** Reads the persisted zustand auth state from localStorage. */
export async function readAuthState(page: Page): Promise<{
  state: { user: { username: string } | null; accessToken: string | null };
}> {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem("taskflow:auth");
    return raw ? JSON.parse(raw) : null;
  });
}

/** True when the httpOnly refresh cookie is present on this context. */
export async function hasAuthCookie(page: Page): Promise<boolean> {
  const cookies = await page.context().cookies();
  return cookies.some((c) => c.name === "taskflow_rt");
}

/** Drops the refresh cookie (forced-logout semantics: nothing left to rotate). */
export async function clearAuthCookie(page: Page): Promise<void> {
  await page.context().clearCookies({ name: "taskflow_rt" });
}

/** Replaces tokens in the persisted session (simulates expiry / forced logout).
 *
 * Goes through the store (e2e seam) so the in-memory session and localStorage
 * change atomically — a bare localStorage write races the store's own
 * persist flush, which rewrites the old tokens a task later. */
export async function tamperAuthTokens(
  page: Page,
  options: { accessToken?: string | null; refreshToken?: string | null },
): Promise<void> {
  const tampered = await page.evaluate(
    ({ accessToken, refreshToken }: { accessToken?: string | null; refreshToken?: string | null }) => {
      const seam = (window as unknown as Record<string, { getState: () => Record<string, unknown>; setState: (p: Record<string, unknown>) => void }>)
        .__taskflowAuth;
      if (!seam) return false;
      const patch: Record<string, unknown> = {};
      if (accessToken !== undefined) patch.accessToken = accessToken;
      if (refreshToken !== undefined) patch.refreshToken = refreshToken;
      seam.setState(patch);
      return true;
    },
    options,
  );
  if (tampered) return;
  await page.evaluate(
    ({ accessToken, refreshToken }: { accessToken?: string | null; refreshToken?: string | null }) => {
      const key = "taskflow:auth";
      const raw = window.localStorage.getItem(key);
      if (!raw) throw new Error("no persisted auth state to tamper with");
      const parsed = JSON.parse(raw);
      if (accessToken !== undefined) parsed.state.accessToken = accessToken;
      if (refreshToken !== undefined) parsed.state.refreshToken = refreshToken;
      window.localStorage.setItem(key, JSON.stringify(parsed));
    },
    options,
  );
}