import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LoginForm } from "./LoginForm";
import { useAuthStore } from "@/stores/auth";
import type { User } from "@/types/api";

const { replaceMock, loginMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  loginMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
}));

const ME: User = {
  id: 1,
  email: "me@example.test",
  username: "me",
  avatar_url: null,
  is_verified: true,
  is_admin: false,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

beforeEach(() => {
  replaceMock.mockReset();
  loginMock.mockReset();
  loginMock.mockResolvedValue(ME);
  useAuthStore.setState({
    user: null,
    status: "unknown",
    ready: true,
    busy: false,
    error: null,
    login: loginMock as unknown as (email: string, password: string) => Promise<User>,
  });
});

describe("LoginForm", () => {
  it("blocks an empty submit with field errors and never calls login", async () => {
    render(<LoginForm />);
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("Email is required.")).toBeInTheDocument();
    expect(screen.getByText("Password is required.")).toBeInTheDocument();
    expect(loginMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed email before hitting the API", async () => {
    render(<LoginForm />);
    await userEvent.type(screen.getByLabelText(/Email/), "not-an-email");
    await userEvent.type(screen.getByLabelText(/Password/), "Passw0rd!xx");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      screen.getByText(/Enter a valid email address/),
    ).toBeInTheDocument();
    expect(loginMock).not.toHaveBeenCalled();
  });

  it("submits valid credentials and routes to the dashboard", async () => {
    render(<LoginForm />);
    await userEvent.type(screen.getByLabelText(/Email/), "me@example.test");
    await userEvent.type(screen.getByLabelText(/Password/), "Passw0rd!xx");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(loginMock).toHaveBeenCalledWith("me@example.test", "Passw0rd!xx");
    expect(replaceMock).toHaveBeenCalledWith("/dashboard");
  });

  it("surfaces the store's server error as an alert", () => {
    useAuthStore.setState({ error: "Invalid email or password." });
    render(<LoginForm />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Invalid email or password.",
    );
  });

  it("disables the button while the store is busy", () => {
    useAuthStore.setState({ busy: true });
    render(<LoginForm />);
    expect(screen.getByRole("button", { name: /Sign in/ })).toBeDisabled();
  });

  it("swallows a rejected login (the store error takes over)", async () => {
    loginMock.mockRejectedValue(new Error("401"));
    render(<LoginForm />);
    await userEvent.type(screen.getByLabelText(/Email/), "me@example.test");
    await userEvent.type(screen.getByLabelText(/Password/), "Passw0rd!xx");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    // No unhandled rejection, no navigation: the alert comes from the store.
    await vi.waitFor(() => expect(loginMock).toHaveBeenCalled());
    expect(replaceMock).not.toHaveBeenCalled();
  });
});