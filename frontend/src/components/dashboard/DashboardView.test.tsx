import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { DashboardView } from "./DashboardView";
import { renderWithQueryClient } from "@/test/utils";
import { mockFetch } from "@/test/fetchMock";
import { useAuthStore } from "@/stores/auth";
import type {
  ActivityLog,
  AnalyticsOverview,
  UpcomingDeadline,
  User,
} from "@/types/api";

const ME: User = {
  id: 1,
  email: "me@example.test",
  username: "lorenzo",
  avatar_url: null,
  is_verified: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function isoDayOffset(days: number): string {
  // Local calendar day, matching how isOverdueDate/daysUntil parse dates.
  const date = new Date();
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

const LATE: UpcomingDeadline = {
  task_id: 11,
  title: "Ship the audit fixes",
  due_date: isoDayOffset(-2),
  project_id: 1,
  project_name: "Platform",
  assignee: { id: 1, username: "lorenzo", avatar_url: null },
};

const SOON: UpcomingDeadline = {
  task_id: 12,
  title: "Write the changelog",
  due_date: isoDayOffset(1),
  project_id: 1,
  project_name: "Platform",
  assignee: null,
};

const ACTIVITY: ActivityLog = {
  id: 5,
  user_id: 1,
  actor: { id: 1, username: "lorenzo", avatar_url: null },
  project_id: 1,
  task_id: 11,
  action: "task.created",
  metadata: { title: "Ship the audit fixes" },
  created_at: "2026-01-02T00:00:00Z",
};

function overview(overrides: Partial<AnalyticsOverview> = {}): AnalyticsOverview {
  return {
    total_projects: 3,
    active_tasks: 7,
    completed_tasks: 21,
    overdue_tasks: 1,
    upcoming_deadlines: [LATE, SOON],
    recent_activity: [ACTIVITY],
    tasks_completed_last_7_days: 4,
    tasks_completed_last_30_days: 12,
    avg_completion_hours: 9.5,
    completion_rate: 0.75,
    ...overrides,
  };
}

const WEEKLY_EMPTY = {
  completed_per_week: [],
  created_per_status: [],
  tasks_by_priority: [],
  overdue_percentage: 0,
  avg_completion_hours: 0,
  total_created_last_30_days: 0,
};

beforeEach(() => {
  useAuthStore.setState({ user: ME, status: "authenticated", ready: true });
});

describe("DashboardView", () => {
  it("greets the user and shows the stat row", async () => {
    mockFetch("GET", /\/api\/analytics\/overview$/, { json: overview() });
    mockFetch("GET", /\/api\/analytics\/tasks$/, { json: WEEKLY_EMPTY });
    renderWithQueryClient(<DashboardView />);

    await waitFor(() =>
      expect(screen.getByText(/Welcome back, lorenzo/)).toBeInTheDocument(),
    );
    // The greeting also renders inside the skeleton branch — wait for the
    // real stat row before asserting on values.
    await waitFor(() => expect(screen.getByText("Projects")).toBeInTheDocument());
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("Active tasks")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText(/4 in the last 7 days/)).toBeInTheDocument();
  });

  it("marks overdue deadlines and links them to the task", async () => {
    mockFetch("GET", /\/api\/analytics\/overview$/, { json: overview() });
    mockFetch("GET", /\/api\/analytics\/tasks$/, { json: WEEKLY_EMPTY });
    renderWithQueryClient(<DashboardView />);

    await waitFor(() => expect(screen.getByText("2d late")).toBeInTheDocument());
    const lateLink = screen.getByRole("link", { name: /Ship the audit fixes/ });
    expect(lateLink).toHaveAttribute("href", "/projects/1/tasks/11");
    expect(screen.queryByText("1d late")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Write the changelog/ })).toHaveAttribute(
      "href",
      "/projects/1/tasks/12",
    );
  });

  it("shows the empty-deadlines copy when nothing is due", async () => {
    mockFetch("GET", /\/api\/analytics\/overview$/, {
      json: overview({ upcoming_deadlines: [] }),
    });
    mockFetch("GET", /\/api\/analytics\/tasks$/, { json: WEEKLY_EMPTY });
    renderWithQueryClient(<DashboardView />);

    await waitFor(() =>
      expect(screen.getByText("Nothing due soon. Nice.")).toBeInTheDocument(),
    );
  });

  it("renders recent activity through the shared sentence", async () => {
    mockFetch("GET", /\/api\/analytics\/overview$/, { json: overview() });
    mockFetch("GET", /\/api\/analytics\/tasks$/, { json: WEEKLY_EMPTY });
    renderWithQueryClient(<DashboardView />);

    await waitFor(() =>
      expect(screen.getByText("Recent activity")).toBeInTheDocument(),
    );
    const section = screen.getByText("Recent activity").closest("section") ?? screen.getByText("Recent activity").parentElement;
    expect(section).not.toBeNull();
    const item = within(section as HTMLElement).getByText("lorenzo");
    expect(item.parentElement?.parentElement).toHaveTextContent(
      /created|task/i,
    );
    expect(
      within(section as HTMLElement).getByRole("link", { name: "view" }),
    ).toHaveAttribute("href", "/projects/1/tasks/11");
  });

  it("falls back to the placeholder when there is no activity", async () => {
    mockFetch("GET", /\/api\/analytics\/overview$/, {
      json: overview({ recent_activity: [] }),
    });
    mockFetch("GET", /\/api\/analytics\/tasks$/, { json: WEEKLY_EMPTY });
    renderWithQueryClient(<DashboardView />);

    await waitFor(() =>
      expect(
        screen.getByText(/Activity will appear here as your team works/),
      ).toBeInTheDocument(),
    );
  });

  it("shows an error state with retry when the overview fails", async () => {
    mockFetch("GET", /\/api\/analytics\/overview$/, {
      status: 500,
      json: { detail: "boom" },
    });
    mockFetch("GET", /\/api\/analytics\/tasks$/, { json: WEEKLY_EMPTY });
    renderWithQueryClient(<DashboardView />);

    await waitFor(() =>
      expect(screen.getByText("Dashboard could not load")).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });
});