import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ForgotPasswordForm } from "./ForgotPasswordForm";
import { fetchCalls, mockFetch } from "@/test/fetchMock";

describe("ForgotPasswordForm", () => {
  it("blocks an empty submit without calling the API", async () => {
    render(<ForgotPasswordForm />);
    await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(screen.getByText("Email is required.")).toBeInTheDocument();
    expect(fetchCalls.filter((call) => call.method === "POST")).toHaveLength(0);
  });

  it("shows the sent state and the dev token when the API returns one", async () => {
    mockFetch("POST", /\/api\/auth\/forgot-password\/?$/, {
      json: { debug_token: "dbg-token-123" },
    });
    render(<ForgotPasswordForm />);
    await userEvent.type(screen.getByLabelText(/Email/), "me@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() =>
      expect(screen.getByText(/a reset link is on its way/i)).toBeInTheDocument(),
    );
    expect(screen.getByText("me@example.test")).toBeInTheDocument();
    expect(screen.getByText("dbg-token-123")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Open reset page with this token/ }),
    ).toHaveAttribute("href", "/reset-password?token=dbg-token-123");
  });

  it("hides the debug block when no token is returned", async () => {
    mockFetch("POST", /\/api\/auth\/forgot-password\/?$/, { json: {} });
    render(<ForgotPasswordForm />);
    await userEvent.type(screen.getByLabelText(/Email/), "me@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() =>
      expect(screen.getByText(/a reset link is on its way/i)).toBeInTheDocument(),
    );
    expect(screen.queryByText(/Debug mode token/)).not.toBeInTheDocument();
  });

  it("surfaces the API error message", async () => {
    mockFetch("POST", /\/api\/auth\/forgot-password\/?$/, {
      status: 500,
      json: { detail: "boom" },
    });
    render(<ForgotPasswordForm />);
    await userEvent.type(screen.getByLabelText(/Email/), "me@example.test");
    await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("boom"));
    // Still on the form so the user can retry.
    expect(
      screen.getByRole("button", { name: "Send reset link" }),
    ).toBeEnabled();
  });
});