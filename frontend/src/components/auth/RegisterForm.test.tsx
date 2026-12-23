import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RegisterForm } from "./RegisterForm";
import { useAuthStore } from "@/stores/auth";
import type { User } from "@/types/api";

const { replaceMock, registerMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  registerMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
}));

const ME: User = {
  id: 1,
  email: "new@example.test",
  username: "newbie",
  avatar_url: null,
  is_verified: false,
  is_admin: false,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

type RegisterInput = { email: string; username: string; password: string };

beforeEach(() => {
  replaceMock.mockReset();
  registerMock.mockReset();
  registerMock.mockResolvedValue(ME);
  useAuthStore.setState({
    user: null,
    status: "unknown",
    ready: true,
    busy: false,
    error: null,
    register: registerMock as unknown as (input: RegisterInput) => Promise<User>,
  });
});

async function fill(user: ReturnType<typeof userEvent.setup>, overrides: Partial<Record<"username" | "email" | "password" | "confirm", string>> = {}) {
  const values = {
    username: "newbie",
    email: "new@example.test",
    password: "Passw0rd!xx",
    confirm: "Passw0rd!xx",
    ...overrides,
  };
  await user.type(screen.getByLabelText(/Username/), values.username);
  await user.type(screen.getByLabelText(/Email/), values.email);
  await user.type(screen.getByLabelText(/^Password/), values.password);
  await user.type(screen.getByLabelText(/Confirm/), values.confirm);
}

describe("RegisterForm", () => {
  it("blocks an empty submit with one error per field", async () => {
    const user = userEvent.setup();
    render(<RegisterForm />);
    await user.click(screen.getByRole("button", { name: /Create account/i }));
    expect(screen.getByText("Username is required.")).toBeInTheDocument();
    expect(screen.getByText("Email is required.")).toBeInTheDocument();
    expect(screen.getByText("Password is required.")).toBeInTheDocument();
    expect(screen.getByText("Please confirm your password.")).toBeInTheDocument();
    expect(registerMock).not.toHaveBeenCalled();
  });

  it("rejects a short or malformed username", async () => {
    const user = userEvent.setup();
    render(<RegisterForm />);
    await fill(user, { username: "ab" });
    await user.click(screen.getByRole("button", { name: /Create account/i }));
    expect(
      screen.getByText("Username must be at least 3 characters."),
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/Username/));
    await user.type(screen.getByLabelText(/Username/), "bad user!");
    await user.click(screen.getByRole("button", { name: /Create account/i }));
    expect(
      screen.getByText(/only contain letters, numbers/),
    ).toBeInTheDocument();
    expect(registerMock).not.toHaveBeenCalled();
  });

  it("rejects mismatched password confirmation", async () => {
    const user = userEvent.setup();
    render(<RegisterForm />);
    await fill(user, { confirm: "Different1!" });
    await user.click(screen.getByRole("button", { name: /Create account/i }));
    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
    expect(registerMock).not.toHaveBeenCalled();
  });

  it("submits a valid form and routes to the dashboard", async () => {
    const user = userEvent.setup();
    render(<RegisterForm />);
    await fill(user);
    await user.click(screen.getByRole("button", { name: /Create account/i }));
    expect(registerMock).toHaveBeenCalledWith({
      email: "new@example.test",
      username: "newbie",
      password: "Passw0rd!xx",
    });
    expect(replaceMock).toHaveBeenCalledWith("/dashboard");
  });

  it("surfaces the store's server error as an alert", () => {
    useAuthStore.setState({ error: "That email is already registered." });
    render(<RegisterForm />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That email is already registered.",
    );
  });
});