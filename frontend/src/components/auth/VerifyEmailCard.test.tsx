import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { VerifyEmailCard } from "./VerifyEmailCard";
import { fetchCalls, mockFetch } from "@/test/fetchMock";

const nav = vi.hoisted(() => ({ token: "verify-tok" as string | null }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (key: string) => (key === "token" ? nav.token : null),
  }),
}));

beforeEach(() => {
  nav.token = "verify-tok";
});

describe("VerifyEmailCard", () => {
  it("explains a missing token without calling the API", () => {
    nav.token = null;
    render(<VerifyEmailCard />);
    expect(
      screen.getByText("This verification link is missing its token."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to profile" })).toHaveAttribute(
      "href",
      "/profile",
    );
    expect(fetchCalls).toHaveLength(0);
  });

  it("shows the verified state and links to the dashboard", async () => {
    mockFetch("GET", /\/api\/auth\/verify-email\?token=verify-tok/, {
      json: { ok: true, email: "me@example.test" },
    });
    render(<VerifyEmailCard />);

    await waitFor(() =>
      expect(
        screen.getByText(/Email me@example\.test is now verified\./),
      ).toBeInTheDocument(),
    );
    expect(screen.getByRole("link", { name: "Open dashboard" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });

  it("shows the failure state and links back to the profile", async () => {
    mockFetch("GET", /\/api\/auth\/verify-email/, {
      status: 400,
      json: { detail: "This link is no longer valid." },
    });
    render(<VerifyEmailCard />);

    await waitFor(() =>
      expect(
        screen.getByText("This link is no longer valid."),
      ).toBeInTheDocument(),
    );
    expect(screen.getByRole("link", { name: "Go to profile" })).toHaveAttribute(
      "href",
      "/profile",
    );
  });
});