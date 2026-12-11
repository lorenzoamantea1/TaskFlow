import { describe, expect, it } from "vitest";
import { createTestQueryClient, wrapperFor } from "@/test/utils";
import { renderHook, waitFor } from "@testing-library/react";
import {
  useAnalyticsOverview,
  useAnalyticsProjects,
  useAnalyticsTasks,
  useAnalyticsTeam,
} from "@/hooks/useAnalytics";
import { fetchCalls, mockFetch } from "@/test/fetchMock";

describe("useAnalytics", () => {
  it.each([
    [
      "overview",
      useAnalyticsOverview,
      /\/api\/analytics\/overview$/,
      { total_projects: 3, active_tasks: 5, completed_tasks: 2, overdue_tasks: 1 },
    ],
    ["tasks", useAnalyticsTasks, /\/api\/analytics\/tasks$/, {}],
    ["projects", useAnalyticsProjects, /\/api\/analytics\/projects$/, {}],
    ["team", useAnalyticsTeam, /\/api\/analytics\/team$/, {}],
  ] as const)(
    "%s hook fetches its endpoint and stores the payload",
    async (_name, hook, pattern, payload) => {
      mockFetch("GET", pattern, { json: payload });
      const client = createTestQueryClient();
      const { result } = renderHook(() => hook(), { wrapper: wrapperFor(client) });

      await waitFor(() => expect(result.current.data).toEqual(payload));
      expect(
        fetchCalls.some((call) => call.method === "GET" && pattern.test(call.url)),
      ).toBe(true);
    },
  );
});
