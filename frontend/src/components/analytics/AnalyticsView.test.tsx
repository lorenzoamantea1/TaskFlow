import { describe, expect, it, vi } from "vitest";
import { createTestQueryClient, wrapperFor } from "@/test/utils";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AnalyticsView } from "@/components/analytics/AnalyticsView";
import { fetchCalls, mockFetch } from "@/test/fetchMock";
import type {
  AnalyticsOverview,
  AnalyticsTasks,
  AnalyticsTeam,
} from "@/types/api";

/*
 * The recharts-backed chart modules are dynamic-imported (ssr:false) and
 * need a measured DOM; in jsdom they are stubbed out — the view's own
 * state machine (loading/error/empty/content per §5.3) is what this file
 * exercises.
 */
vi.mock("@/components/charts/ThroughputChart", async () => {
  const React = await import("react");
  return {
    default: () => React.createElement("div", { "data-testid": "throughput-chart" }),
  };
});
vi.mock("@/components/charts/PriorityDonut", async () => {
  const React = await import("react");
  return {
    default: () => React.createElement("div", { "data-testid": "priority-donut" }),
  };
});

const OVERVIEW: AnalyticsOverview = {
  total_projects: 3,
  active_tasks: 5,
  completed_tasks: 2,
  overdue_tasks: 1,
  upcoming_deadlines: [],
  recent_activity: [],
  tasks_completed_last_7_days: 1,
  tasks_completed_last_30_days: 4,
  avg_completion_hours: 12.5,
  completion_rate: 0.4,
};

const TASKS: AnalyticsTasks = {
  completed_per_week: [{ week_start: "2026-01-01", count: 2 }],
  created_per_status: [{ status: "todo", count: 3 }],
  tasks_by_priority: [{ priority: "high", count: 2 }],
  overdue_percentage: 10,
  avg_completion_hours: 12,
  total_created_last_30_days: 8,
  total_completed_last_30_days: 4,
};

const TEAM: AnalyticsTeam = {
  members: [
    {
      user_id: 1,
      username: "alice",
      tasks_assigned: 3,
      tasks_completed: 2,
      overdue: 0,
      avg_completion_hours: 8,
    },
  ],
  team_avg_completion_hours: 8,
};

function mockAll(options: {
  overviewStatus?: number;
  tasksStatus?: number;
  projectsEmpty?: boolean;
  teamEmpty?: boolean;
} = {}) {
  mockFetch("GET", /\/api\/analytics\/overview$/, {
    status: options.overviewStatus ?? 200,
    json: options.overviewStatus ? { detail: "boom" } : OVERVIEW,
  });
  mockFetch("GET", /\/api\/analytics\/tasks$/, {
    status: options.tasksStatus ?? 200,
    json: options.tasksStatus ? { detail: "boom" } : TASKS,
  });
  mockFetch("GET", /\/api\/analytics\/projects$/, {
    json: options.projectsEmpty
      ? { items: [] }
      : {
          items: [
            {
              project_id: 1,
              name: "Apollo",
              total_tasks: 10,
              completed_tasks: 4,
              completion_percentage: 40,
              overdue_percentage: 10,
            },
          ],
        },
  });
  mockFetch("GET", /\/api\/analytics\/team$/, {
    json: options.teamEmpty ? { members: [], team_avg_completion_hours: 0 } : TEAM,
  });
}

function renderView() {
  const client = createTestQueryClient();
  return render(<AnalyticsView />, { wrapper: wrapperFor(client) });
}

describe("AnalyticsView", () => {
  it("renders the stat strip and every section with data", async () => {
    mockAll();
    renderView();

    expect(
      await screen.findByRole("heading", { name: "Analytics" }),
    ).toBeInTheDocument();
    // The stat strip waits on overview+tasks — resolve it first.
    expect(await screen.findByText("Projects")).toBeInTheDocument();
    expect(screen.getByText("Active tasks")).toBeInTheDocument();
    // Chart sections carry their ChartFrame titles; stubbed charts resolve.
    expect(screen.getByText("Tasks completed per week")).toBeInTheDocument();
    expect(screen.getByText("Tasks by priority")).toBeInTheDocument();
    expect(await screen.findByTestId("throughput-chart")).toBeInTheDocument();
    // Project completion + team workload rows.
    expect(screen.getByText("Apollo")).toBeInTheDocument();
    expect(screen.getByText("alice")).toBeInTheDocument();
  });

  it("fails the whole stat strip when overview or tasks fail, and Retry recovers", async () => {
    const user = userEvent.setup();
    mockAll({ tasksStatus: 500 });
    renderView();

    expect(
      await screen.findByText("Analytics could not be loaded"),
    ).toBeInTheDocument();

    // Recover: re-register a healthy tasks payload, then Retry. Several
    // sections render their own retry (stat strip + each tasks-driven chart);
    // any of them refetches the failing query.
    mockFetch("GET", /\/api\/analytics\/tasks$/, { json: TASKS });
    const retries = screen.getAllByRole("button", { name: /retry/i });
    expect(retries.length).toBeGreaterThan(0);
    await user.click(retries[0]);

    await waitFor(() =>
      expect(screen.queryByText("Analytics could not be loaded")).toBeNull(),
    );
    expect(screen.getByText("Active tasks")).toBeInTheDocument();
  });

  it("keeps healthy sections alive when one query fails (§5.3)", async () => {
    mockAll({ tasksStatus: 500 });
    renderView();

    // The stat strip failed…
    expect(await screen.findByText("Analytics could not be loaded")).toBeInTheDocument();
    // …but the projects section is independent and still renders its row.
    expect(screen.getByText("Apollo")).toBeInTheDocument();
    expect(screen.getByText("alice")).toBeInTheDocument();
  });

  it("shows inline empty states for projects and team", async () => {
    mockAll({ projectsEmpty: true, teamEmpty: true });
    renderView();

    expect(await screen.findByText("No projects yet")).toBeInTheDocument();
    expect(screen.getByText("No team data yet")).toBeInTheDocument();
  });

  it("does not request analytics endpoints more than once per mount", async () => {
    mockAll();
    renderView();

    await screen.findByText("Analytics");
    const analyticsCalls = fetchCalls.filter((call) =>
      call.url.includes("/api/analytics/"),
    );
    // Four distinct endpoints; dedup means one call each despite the shared
    // query tree (no remount loops).
    expect(analyticsCalls.length).toBe(4);
  });
});