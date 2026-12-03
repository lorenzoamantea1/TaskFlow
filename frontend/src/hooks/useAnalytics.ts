import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";

const STALE_TIME = 60_000;

export function useAnalyticsOverview() {
  return useQuery({
    queryKey: queryKeys.analytics("overview"),
    queryFn: api.analytics.overview,
    staleTime: STALE_TIME,
  });
}

export function useAnalyticsTasks() {
  return useQuery({
    queryKey: queryKeys.analytics("tasks"),
    queryFn: api.analytics.tasks,
    staleTime: STALE_TIME,
  });
}

export function useAnalyticsProjects() {
  return useQuery({
    queryKey: queryKeys.analytics("projects"),
    queryFn: api.analytics.projects,
    staleTime: STALE_TIME,
  });
}

export function useAnalyticsTeam() {
  return useQuery({
    queryKey: queryKeys.analytics("team"),
    queryFn: api.analytics.team,
    staleTime: STALE_TIME,
  });
}

export function useRecentActivity(params: { project_id?: number; limit?: number } = {}) {
  return useQuery({
    queryKey: queryKeys.activity(params),
    queryFn: () => api.activity.list(params),
  });
}
