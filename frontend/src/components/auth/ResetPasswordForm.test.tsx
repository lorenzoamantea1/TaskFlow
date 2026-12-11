import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ResetPasswordForm } from "./ResetPasswordForm";
import { fetchCalls, mockFetch } from "@/test/fetchMock";

const nav = vi.hoisted(() => ({ token: "tok-123" as string | null }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (key: string) => (key === "token" ? nav.token : null),
  }),
}));

function lastPostBody(): Record<string, unknown> {
  const post = fetchCalls.filter((call) => call.method === "POST").at(-1);
  expect(post).toBeDefined();
  return JSON.parse(post?.body as string) as Record<string, unknown>;
}

beforeEach(() => {
  nav.token = "tok-123";
  mockFetch("POST", /\/api\/auth\/reset-password$/, { json: { ok: true } });
});

describe("ResetPasswordForm", () => {
  it("warns and disables submit when the token is missing", async () => {
    nav.token = null;
    render(<ResetPasswordForm />);
    expect(
      screen.getByText(/This page needs the/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Update password" }),
    ).toBeDisabled();
    expect(fetchCalls.filter((call) => call.method === "POST")).toHaveLength(0);
  });

  it("blocks a too-short password without posting", async () => {
    render(<ResetPasswordForm />);
    await userEvent.type(screen.getByLabelText(/New password/), "short");
    await userEvent.click(screen.getByRole("button", { name: "Update password" }));
    expect(screen.getByText(/at least 8 characters/i)).toBeInTheDocument();
    expect(fetchCalls.filter((call) => call.method === "POST")).toHaveLength(0);
  });

  it("blocks mismatched confirmation", async () => {
    render(<ResetPasswordForm />);
    await userEvent.type(screen.getByLabelText(/New password/), "Passw0rd!xx");
    await userEvent.type(screen.getByLabelText(/Confirm new password/), "Different1!");
    await userEvent.click(screen.getByRole("button", { name: "Update password" }));
    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
    expect(fetchCalls.filter((call) => call.method === "POST")).toHaveLength(0);
  });

  it("posts the token and password, then shows the success state", async () => {
    render(<ResetPasswordForm />);
    await userEvent.type(screen.getByLabelText(/New password/), "Passw0rd!xx");
    await userEvent.type(screen.getByLabelText(/Confirm new password/), "Passw0rd!xx");
    await userEvent.click(screen.getByRole("button", { name: "Update password" }));

    await waitFor(() =>
      expect(screen.getByText(/Your password has been updated/)).toBeInTheDocument(),
    );
    expect(lastPostBody()).toEqual({ token: "tok-123", password: "Passw0rd!xx" });
    expect(screen.getByRole("link", { name: "Go to sign in" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("surfaces the API error and re-enables the button", async () => {
    mockFetch("POST", /\/api\/auth\/reset-password$/, {
      status: 400,
      json: { detail: "Token expired" },
    });
    render(<ResetPasswordForm />);
    await userEvent.type(screen.getByLabelText(/New password/), "Passw0rd!xx");
    await userEvent.type(screen.getByLabelText(/Confirm new password/), "Passw0rd!xx");
    await userEvent.click(screen.getByRole("button", { name: "Update password" }));

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Token expired"),
    );
    expect(
      screen.getByRole("button", { name: "Update password" }),
    ).toBeEnabled();
  });
});