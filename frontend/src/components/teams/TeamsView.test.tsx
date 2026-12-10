import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TeamsView } from "@/components/teams/TeamsView";
import { useAuthStore } from "@/stores/auth";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type { Project, Role, Team, TeamMember, User } from "@/types/api";

const ME: User = {
  id: 1,
  username: "alice",
  email: "alice@example.com",
  avatar_url: null,
  is_verified: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function member(user_id: number, username: string, role: Role): TeamMember {
  return {
    user_id,
    username,
    email: `${username}@example.com`,
    avatar_url: null,
    role,
    joined_at: "2026-01-10T00:00:00Z",
  };
}

// Alice owns Platform (3 members) and is a plain member of Design (2).
const PLATFORM: Team = {
  id: 1,
  name: "Platform",
  description: null,
  owner_id: 1,
  created_at: "2026-01-15T00:00:00Z",
  members: [member(1, "alice", "owner"), member(2, "bob", "member"), member(3, "carol", "viewer")],
};
const DESIGN: Team = {
  id: 2,
  name: "Design",
  description: "Brand, UI and the design system.",
  owner_id: 7,
  created_at: "2026-02-01T00:00:00Z",
  members: [member(7, "bob", "owner"), member(1, "alice", "member")],
};

function project(id: number, team_id: number | null): Project {
  return {
    id,
    name: `Project ${id}`,
    description: null,
    owner_id: 1,
    team_id,
    status: "active",
    priority: "medium",
    start_date: null,
    deadline: null,
    created_at: "2026-01-05T00:00:00Z",
    updated_at: "2026-01-05T00:00:00Z",
    progress: 0,
    task_count: 0,
    completed_task_count: 0,
    members: [],
  };
}

// Two projects on Platform, one on Design, one team-less.
const PROJECTS = [project(10, 1), project(11, 1), project(12, 2), project(13, null)];

function envelope<T>(items: T[]) {
  return { items, total: items.length, page: 1, page_size: 100 };
}

function renderView() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TeamsView />
    </QueryClientProvider>,
  );
}

function mockTeamsAndProjects() {
  mockFetch("GET", /\/api\/teams/, { json: envelope([PLATFORM, DESIGN]) });
  mockFetch("GET", /\/api\/projects/, { json: envelope(PROJECTS) });
}

beforeEach(() => {
  useAuthStore.setState({ user: ME, status: "authenticated" });
});

describe("TeamsView team cards", () => {
  it("shows member count, your role badge and the created date", async () => {
    mockTeamsAndProjects();
    renderView();

    // Platform: alice is the owner, 3 members, created Jan 15, 2026.
    expect(await screen.findByText("Platform")).toBeInTheDocument();
    expect(screen.getByText("3 members")).toBeInTheDocument();
    expect(screen.getByText("Owner")).toBeInTheDocument();
    expect(screen.getByText("Created Jan 15, 2026")).toBeInTheDocument();

    // Design: alice is a plain member, 2 members.
    expect(screen.getByText("Design")).toBeInTheDocument();
    expect(screen.getByText("2 members")).toBeInTheDocument();
    expect(screen.getByText("Member")).toBeInTheDocument();
  });

  it("counts projects per team from the shared projects query", async () => {
    mockTeamsAndProjects();
    renderView();

    expect(await screen.findByText("Platform")).toBeInTheDocument();
    // Platform has 2 projects, Design 1; the team-less project counts for
    // nobody (so no "4 projects" anywhere).
    expect(screen.getByText("2 projects")).toBeInTheDocument();
    expect(screen.getByText("1 project")).toBeInTheDocument();
    expect(screen.queryByText("4 projects")).not.toBeInTheDocument();
  });

  it("hides the project segment while the projects query has no data", async () => {
    // Teams resolve, projects are left unmocked → query errors → the count
    // must simply not render (never a flashing fake "0 projects").
    mockFetch("GET", /\/api\/teams/, { json: envelope([PLATFORM]) });
    renderView();

    expect(await screen.findByText("Platform")).toBeInTheDocument();
    expect(screen.getByText("3 members")).toBeInTheDocument();
    expect(screen.queryByText(/projects?$/)).not.toBeInTheDocument();
  });

  it("shows a team description when present and nothing when it is null", async () => {
    mockTeamsAndProjects();
    renderView();

    expect(await screen.findByText("Platform")).toBeInTheDocument();
    // Design carries a blurb; Platform's is null → no empty paragraph.
    expect(screen.getByText("Brand, UI and the design system.")).toBeInTheDocument();
    const platformCard = screen.getByText("Platform").closest("article");
    expect(platformCard).not.toBeNull();
    expect(platformCard?.textContent).not.toContain("undefined");
  });

  it("offers Delete only on teams the user owns", async () => {
    mockTeamsAndProjects();
    renderView();

    expect(await screen.findByText("Platform")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actions for Platform" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Actions for Design" })).not.toBeInTheDocument();

    // The owner delete path opens the confirm dialog.
    fireEvent.click(screen.getByRole("button", { name: "Actions for Platform" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete team" }));
    expect(await screen.findByText(/Delete “Platform”\?/)).toBeInTheDocument();
  });

  it("blocks team creation below the 2-character minimum", async () => {
    mockFetch("GET", /\/api\/teams/, { json: envelope([]) });
    renderView();

    fireEvent.click(await screen.findByRole("button", { name: /New team/ }));
    fireEvent.change(screen.getByLabelText(/Team name/), { target: { value: "a" } });
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));

    expect(await screen.findByText(/at least 2 characters/)).toBeInTheDocument();
  });

  it("sends the optional description when creating a team", async () => {
    mockFetch("GET", /\/api\/teams/, { json: envelope([]) });
    mockFetch("POST", /\/api\/teams/, { json: { ...DESIGN, name: "Growth" }, status: 201 });
    renderView();

    fireEvent.click(await screen.findByRole("button", { name: /New team/ }));
    fireEvent.change(screen.getByLabelText(/Team name/), { target: { value: "Growth" } });
    fireEvent.change(screen.getByLabelText(/Description/), {
      target: { value: "Funnel and activation" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));

    await waitFor(() => {
      const post = fetchCalls.find((call) => call.method === "POST");
      expect(post).toBeDefined();
      expect(JSON.parse(String(post?.body))).toMatchObject({
        name: "Growth",
        description: "Funnel and activation",
      });
    });
  });
});