import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { toast } from "@/stores/toast";
import type { Project, ProjectListFilters } from "@/types/api";

export function useProjects(filters: ProjectListFilters = {}) {
  return useQuery({
    queryKey: queryKeys.projects(filters),
    queryFn: () => api.projects.list(filters),
  });
}

/**
 * id → name map for chip labels (audit D11). Memoized on the query data so
 * the Map identity is stable across renders; TanStack dedupes this with any
 * other useProjects({ page_size: 100 }) call in the same tree, so views that
 * also need the option list keep their own query without a second fetch.
 */
export function useProjectNames(): Map<number, string> {
  const { data } = useProjects({ page_size: 100 });
  return useMemo(
    () => new Map((data?.items ?? []).map((project) => [project.id, project.name])),
    [data],
  );
}

export function useProject(projectId: number | null) {
  return useQuery({
    queryKey: queryKeys.project(projectId ?? 0),
    queryFn: () => api.projects.get(projectId as number),
    enabled: projectId !== null,
  });
}

export function useProjectTags(projectId: number | null) {
  return useQuery({
    queryKey: queryKeys.tags(projectId ?? 0),
    queryFn: () => api.projects.tags(projectId as number),
    enabled: projectId !== null,
    staleTime: 30_000,
  });
}

export function useProjectActivity(
  projectId: number | null,
  params: { page?: number; page_size?: number } = {},
) {
  return useQuery({
    queryKey: [...queryKeys.projectActivity(projectId ?? 0), params],
    queryFn: () => api.projects.activity(projectId as number, params),
    enabled: projectId !== null,
  });
}

export function useCreateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.projects.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      toast.success("Project created");
    },
    onError: (error: unknown) =>
      toast.error("Could not create project", (error as ApiError).message),
  });
}

export function useUpdateProject(projectId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof api.projects.update>[1]) =>
      api.projects.update(projectId, input),
    onSuccess: (project) => {
      queryClient.setQueryData(queryKeys.project(projectId), project);
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.analyticsAll });
      toast.success("Project updated");
    },
    onError: (error: ApiError) =>
      toast.error("Could not update project", error.message),
  });
}

export function useArchiveProject(projectId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (archived: boolean) => api.projects.archive(projectId, archived),
    onSuccess: (project) => {
      queryClient.setQueryData(queryKeys.project(projectId), project);
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      toast.success(project.status === "archived" ? "Project archived" : "Project restored");
    },
    onError: (error: ApiError) =>
      toast.error("Could not change archive state", error.message),
  });
}

export function useDeleteProject(projectId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.projects.remove(projectId),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: queryKeys.project(projectId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.analyticsAll });
      toast.success("Project deleted");
    },
    onError: (error: ApiError) =>
      toast.error("Could not delete project", error.message),
  });
}

function syncProjectCache(
  queryClient: ReturnType<typeof useQueryClient>,
  project: Project,
) {
  queryClient.setQueryData(queryKeys.project(project.id), project);
  queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
}

export function useProjectMemberMutations(projectId: number) {
  const queryClient = useQueryClient();

  const invite = useMutation({
    mutationFn: (input: { email: string; role: Parameters<typeof api.projects.addMember>[1]["role"] }) =>
      api.projects.addMember(projectId, input),
    onSuccess: (project) => {
      syncProjectCache(queryClient, project);
      toast.success("Invitation sent", `${project.name} now has ${project.members.length} members.`);
    },
    onError: (error: ApiError) => toast.error("Invitation failed", error.message),
  });

  const changeRole = useMutation({
    mutationFn: (input: { userId: number; role: Parameters<typeof api.projects.updateMemberRole>[2] }) =>
      api.projects.updateMemberRole(projectId, input.userId, input.role),
    onSuccess: (project) => {
      syncProjectCache(queryClient, project);
      toast.success("Role updated");
    },
    onError: (error: ApiError) => toast.error("Could not change role", error.message),
  });

  const removeMember = useMutation({
    mutationFn: (userId: number) => api.projects.removeMember(projectId, userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.project(projectId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      toast.success("Member removed");
    },
    onError: (error: ApiError) => toast.error("Could not remove member", error.message),
  });

  return { invite, changeRole, removeMember };
}
