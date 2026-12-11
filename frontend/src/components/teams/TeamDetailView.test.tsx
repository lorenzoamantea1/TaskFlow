import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TeamDetailView } from "@/components/teams/TeamDetailView";
import { useAuthStore } from "@/stores/auth";
import { mockFetch } from "@/test/fetchMock";
import { queryKeys } from "@/services/queryKeys";
import type { Project, Team, User } from "@/types/api";

const ME: User = {
  id: 1,
  username: "alice",
  email: "alice@example.com",
  avatar_url: null,
  is_verified: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const PLATFORM: Team = {
  id: 1,
  name: "Platform",
  description: null,
  owner_id: 1,
  created_at: "2026-01-15T00:00:00Z",
  members: [
    {
      user_id: 1,
      username: "alice",
      email: "alice@example.com",
      avatar_url: null,
      role: "owner",
      joined_at: "2026-01-10T00:00:00Z",
    },
  ],
};

const LINKED: Project = {
  id: 9,
  name: "Ship It",
  description: null,
  owner_id: 1,
  team_id: 1,
  status: "active",
  priority: "medium",
  start_date: null,
  deadline: null,
  created_at: "2026-02-01T00:00:00Z",
  updated_at: "2026-02-01T00:00:00Z",
} as Project;

function envelope<T>(items: T[]) {
  return { items, total: items.length, page: 1, page_size: 50 };
}

let queryClient: QueryClient;

function renderView() {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TeamDetailView />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useAuthStore.setState({ user: ME, status: "authenticated" });
  mockFetch("GET", /\/api\/teams\/1$/, { json: PLATFORM });
  mockFetch("GET", /\/api\/projects/, { json: envelope([LINKED]) });
});

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "1" }),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
}));

describe("TeamDetailView", () => {
  it("renders members, the rename form and linked projects", async () => {
    renderView();

    await waitFor(() => expect(screen.getByText("alice")).toBeInTheDocument());
    expect(
      screen.getByRole("link", { name: /Ship It/ }),
    ).toHaveAttribute("href", "/projects/9");
    const nameInput = screen.getByLabelText("Team name") as HTMLInputElement;
    expect(nameInput.value).toBe("Platform");
  });

  it("follows a server-side rename until the user types (audit D4)", async () => {
    renderView();
    await waitFor(() =>
      expect((screen.getByLabelText("Team name") as HTMLInputElement).value).toBe(
        "Platform",
      ),
    );

    // A teammate renames the team; the untouched form follows the cache.
    // TanStack batches cache notifications outside React's act(), so the
    // re-render lands on a later tick — waitFor covers the flush.
    act(() => {
      queryClient.setQueryData(queryKeys.team(1), {
        ...PLATFORM,
        name: "Platform Core",
      });
    });
    await waitFor(() =>
      expect(
        (screen.getByLabelText("Team name") as HTMLInputElement).value,
      ).toBe("Platform Core"),
    );

    // Once the user has typed, their draft wins over later server values.
    fireEvent.change(screen.getByLabelText("Team name"), {
      target: { value: "My draft" },
    });
    act(() => {
      queryClient.setQueryData(queryKeys.team(1), {
        ...PLATFORM,
        name: "Platform Core II",
      });
    });
    await waitFor(() =>
      expect(
        (queryClient.getQueryData(queryKeys.team(1)) as Team).name,
      ).toBe("Platform Core II"),
    );
    expect((screen.getByLabelText("Team name") as HTMLInputElement).value).toBe(
      "My draft",
    );
  });
});