/**
 * 401 handling golden paths (IMPROVEMENT_PLAN 3.4d):
 *
 *  1. Access token expired but the refresh token is still valid → the API
 *     client refreshes once, retries, and the user never notices (no crash,
 *     no bounce to /login, tokens rotated in storage).
 *  2. Session truly dead (both tokens garbage, as after a forced logout /
 *     password reset) → navigating with the stale session redirects to
 *     /login and no stale user data survives anywhere on the page.
 *
 * Expiry is simulated by tampering with the persisted zustand session in
 * localStorage (`taskflow:auth`) — the same store the app rehydrates from on
 * boot — which is exactly the state an expired/revoked session leaves behind.
 */
import { expect, test } from "@playwright/test";
import {
  loginViaUi,
  makeUser,
  paceAuthCall,
  clearAuthCookie,
  hasAuthCookie,
  readAuthState,
  registerViaApi,
  tamperAuthTokens,
} from "./helpers";

test("expired access token: silent refresh keeps the session alive", async ({
  page,
  request,
}) => {
  const user = makeUser("s401alive");
  await registerViaApi(request, user);
  await loginViaUi(page, user);

  const before = await readAuthState(page);
  expect(before.state.accessToken).toBeTruthy();
  // Pentest #386: the refresh token lives in the httpOnly cookie now, not in
  // the persisted store; the reload below exercises exactly that carriage.
  expect(await hasAuthCookie(page)).toBeTruthy();

  // Expire the access token only; the refresh token stays valid. The app will
  // spend one rate-limit slot on its implicit POST /api/auth/refresh —
  // reserve it before reloading.
  await paceAuthCall();
  await tamperAuthTokens(page, { accessToken: "e2e.expired.access.token" });
  await page.reload();

  // bootstrap() → GET /me 401 → POST /auth/refresh → retry: still signed in.
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  // The tampered token was replaced by the rotated pair from /auth/refresh.
  const after = await readAuthState(page);
  expect(after.state.accessToken).toBeTruthy();
  expect(after.state.accessToken).not.toBe("e2e.expired.access.token");
  expect(after.state.user?.username).toBe(user.username);
});

test("dead session: navigate → redirect to /login, no stale user data", async ({
  page,
  request,
}) => {
  const user = makeUser("s401dead");
  await registerViaApi(request, user);
  await loginViaUi(page, user);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  // Force-logout semantics: both tokens are now useless. The failed refresh
  // attempt still counts against the auth rate limit — reserve the slot.
  await paceAuthCall();
  await tamperAuthTokens(page, {
    accessToken: "e2e.dead.access.token",
    refreshToken: "e2e.dead.refresh.token",
  });
  // Forced-logout semantics: drop the cookie carriage too, so nothing is
  // left to rotate into the dead session.
  await clearAuthCookie(page);

  // Full navigation with the stale persisted session.
  await page.goto("/dashboard");

  // Redirected to login — no crash, no blank error screen.
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator("#login-email")).toBeVisible();

  // No stale user data anywhere on the page (query cache is cleared on
  // unauthorized, IMPROVEMENT_PLAN 1.3).
  await expect(page.getByText(user.username)).toHaveCount(0);
  await expect(page.getByText(user.email)).toHaveCount(0);
});