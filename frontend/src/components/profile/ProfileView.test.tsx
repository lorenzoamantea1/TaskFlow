import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProfileView } from "@/components/profile/ProfileView";
import { useAuthStore } from "@/stores/auth";
import { useToastStore } from "@/stores/toast";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { User } from "@/types/api";

function userFixture(overrides: Partial<User> = {}): User {
  return {
    id: 1,
    username: "alice",
    email: "alice@example.com",
    avatar_url: null,
    is_verified: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

const EMPTY_PROJECTS = { items: [], total: 0, page: 1, page_size: 100 };

function renderView() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProfileView />
    </QueryClientProvider>,
  );
}

function mockCommonEndpoints() {
  mockFetch("GET", /\/api\/projects/, { json: EMPTY_PROJECTS });
  mockFetch("GET", /\/api\/teams/, { json: EMPTY_PROJECTS });
}

function toastMessages(): string[] {
  return useToastStore.getState().toasts.map((entry) => entry.title);
}

beforeEach(() => {
  mockCommonEndpoints();
  useToastStore.getState().clear();
  useAuthStore.setState({ user: userFixture(), status: "authenticated" });
});

describe("ProfileView editing (Batch 6 §5)", () => {
  it("validates the username with the shared rules and blocks save while invalid", async () => {
    renderView();

    const input = await screen.findByLabelText(/^Username/);
    fireEvent.change(input, { target: { value: "ab" } });

    expect(
      screen.getByText("Username must be at least 3 characters."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    // No PATCH was fired.
    expect(fetchCalls.some((entry) => entry.method === "PATCH")).toBe(false);
  });

  it("saves a valid username via PATCH and updates the session user", async () => {
    const updated = userFixture({ username: "newname" });
    mockFetch("PATCH", /\/api\/auth\/me/, { json: updated });

    renderView();

    const input = await screen.findByLabelText(/^Username/);
    fireEvent.change(input, { target: { value: "newname" } });
    const save = screen.getByRole("button", { name: "Save changes" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);

    await waitFor(() =>
      expect(
        fetchCalls.some((entry) => entry.method === "PATCH" && entry.url.includes("/api/auth/me")),
      ).toBe(true),
    );
    const call = fetchCalls.find((entry) => entry.method === "PATCH");
    expect(JSON.parse(String(call?.body))).toEqual({ username: "newname" });

    // Toast + session user updated so the topbar/avatar follow.
    await waitFor(() => expect(toastMessages()).toContain("Profile updated"));
    expect(useAuthStore.getState().user?.username).toBe("newname");
  });

  it("surfaces a 409 username clash as an error toast", async () => {
    mockFetch("PATCH", /\/api\/auth\/me/, {
      status: 409,
      json: { detail: "Username is already taken." },
    });

    renderView();

    const input = await screen.findByLabelText(/^Username/);
    fireEvent.change(input, { target: { value: "taken" } });
    const save = screen.getByRole("button", { name: "Save changes" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);

    await waitFor(() =>
      expect(toastMessages()).toContain("That username is already taken"),
    );
    // The session user is untouched.
    expect(useAuthStore.getState().user?.username).toBe("alice");
  });

  it("removes the avatar by clearing it (sends null)", async () => {
    useAuthStore.setState({
      user: userFixture({ avatar_url: "https://cdn.example.com/a.png" }),
    });
    mockFetch("PATCH", /\/api\/auth\/me/, {
      json: userFixture({ avatar_url: null }),
    });

    renderView();

    await screen.findByLabelText(/^Username/);
    // Preview reflects the current avatar.
    expect(screen.getByText("Avatar preview")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove avatar" }));
    expect(screen.getByLabelText(/^Avatar URL/)).toHaveValue("");

    const save = screen.getByRole("button", { name: "Save changes" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);

    await waitFor(() =>
      expect(
        fetchCalls.some((entry) => entry.method === "PATCH" && entry.url.includes("/api/auth/me")),
      ).toBe(true),
    );
    const call = fetchCalls.find((entry) => entry.method === "PATCH");
    expect(JSON.parse(String(call?.body))).toEqual({ avatar_url: null });
  });

  it("resends the verification email when the address is unverified", async () => {
    useAuthStore.setState({ user: userFixture({ is_verified: false }) });
    mockFetch("POST", /\/api\/auth\/resend-verification/, { json: { ok: true } });

    renderView();

    const button = await screen.findByRole("button", {
      name: "Resend verification email",
    });
    fireEvent.click(button);

    await waitFor(() =>
      expect(
        fetchCalls.some(
          (entry) =>
            entry.method === "POST" &&
            entry.url.includes("/api/auth/resend-verification"),
        ),
      ).toBe(true),
    );
    await waitFor(() => expect(toastMessages()).toContain("Verification email sent"));
  });

  it("keeps save disabled while nothing changed", async () => {
    renderView();

    await screen.findByLabelText(/^Username/);
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });
});