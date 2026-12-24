import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import { useAuthStore } from "@/stores/auth";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
}));

const TOKENS = { access_token: "fresh-access", refresh_token: "fresh-refresh" };

function lastPostBody(): Record<string, unknown> {
  const post = fetchCalls.filter((call) => call.method === "POST").at(-1);
  expect(post).toBeDefined();
  return JSON.parse(post?.body as string) as Record<string, unknown>;
}

async function fill(
  current: string,
  password: string,
  confirm = password,
): Promise<void> {
  // userEvent.type rejects an empty string; skip untouched fields.
  if (current) await userEvent.type(screen.getByLabelText(/Current password/), current);
  await userEvent.type(screen.getByLabelText(/^New password/), password);
  await userEvent.type(screen.getByLabelText(/Confirm new password/), confirm);
}

beforeEach(() => {
  // Tokens reset too: the store outlives a test and the success case seeds
  // a rotated pair.
  useAuthStore.setState({
    status: "authenticated",
    ready: true,
    accessToken: null,
    refreshToken: null,
  });
  mockFetch("POST", /\/api\/auth\/change-password$/, { json: TOKENS });
});

describe("ChangePasswordForm", () => {
  it("requires the current password before posting", async () => {
    render(<ChangePasswordForm />);
    await fill("", "Passw0rd!xx");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByText(/Enter your current password/i)).toBeInTheDocument();
    expect(fetchCalls.filter((call) => call.method === "POST")).toHaveLength(0);
  });

  it("blocks a too-short new password without posting", async () => {
    render(<ChangePasswordForm />);
    await fill("OldPassw0rd!", "short");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByText(/at least 8 characters/i)).toBeInTheDocument();
    expect(fetchCalls.filter((call) => call.method === "POST")).toHaveLength(0);
  });

  it("blocks a mismatched confirmation", async () => {
    render(<ChangePasswordForm />);
    await fill("OldPassw0rd!", "Passw0rd!xx", "Different1!");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
    expect(fetchCalls.filter((call) => call.method === "POST")).toHaveLength(0);
  });

  it("posts both passwords, seeds the fresh pair and shows the success state", async () => {
    render(<ChangePasswordForm />);
    await fill("OldPassw0rd!", "Passw0rd!xx");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(() =>
      expect(
        screen.getByText(/Every other session has been signed out/),
      ).toBeInTheDocument(),
    );
    expect(lastPostBody()).toEqual({
      current_password: "OldPassw0rd!",
      new_password: "Passw0rd!xx",
    });
    // This browser stays signed in with the rotated pair.
    expect(useAuthStore.getState().accessToken).toBe("fresh-access");
    expect(
      screen.getByRole("link", { name: "Back to profile" }),
    ).toHaveAttribute("href", "/profile");
  });

  it("shows the server's message when the current password is wrong", async () => {
    mockFetch("POST", /\/api\/auth\/change-password$/, {
      status: 403,
      json: { detail: "Current password is incorrect." },
    });
    render(<ChangePasswordForm />);
    await fill("WrongPassw0rd!", "Passw0rd!xx");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Current password is incorrect.",
      ),
    );
    // No success state: the session and the password are untouched.
    expect(useAuthStore.getState().accessToken).not.toBe("fresh-access");
  });
});