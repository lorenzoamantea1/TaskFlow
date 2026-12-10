"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LayoutGrid, List, Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/shell/Blocks";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { ProjectListRow } from "@/components/projects/ProjectListRow";
import { ProjectFormModal } from "@/components/projects/ProjectFormModal";
import { ConfirmDialog } from "@/components/ui/Modal";
import {
  EmptyState,
  ErrorState,
  SkeletonCard,
  SkeletonRows,
} from "@/components/ui/States";
import { Select, Input } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { Pagination } from "@/components/ui/Tabs";
import { useProjects } from "@/hooks/useProjects";
import { useAuthStore } from "@/stores/auth";
import { useSettingsStore } from "@/stores/settings";
import { toast } from "@/stores/toast";
import { api, ApiError } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { effectiveProjectRole, canDeleteProject, canEditProject } from "@/utils/rbac";
import { PRIORITIES, PROJECT_STATUSES, type Project } from "@/types/api";
import { PRIORITY_LABELS, PROJECT_STATUS_LABELS } from "@/utils/labels";

const PAGE_SIZE = 50;

export function ProjectsView() {
  const user = useAuthStore((state) => state.user);
  const view = useSettingsStore((state) => state.projectsView);
  const setView = useSettingsStore((state) => state.setProjectsView);

  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Project | null>(null);

  const searchTimerRef = useRef<number | null>(null);
  const clearSearchTimer = () => {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
  };
  // Cancel a pending debounce on unmount.
  useEffect(() => {
    return () => {
      if (searchTimerRef.current !== null) window.clearTimeout(searchTimerRef.current);
    };
  }, []);

  // Any filter change invalidates the current page position. Adjusted during
  // render (not in an effect) per the React "state from props" pattern.
  const filterKey = `${status}|${priority}|${debouncedSearch}`;
  const [seenFilterKey, setSeenFilterKey] = useState(filterKey);
  if (seenFilterKey !== filterKey) {
    setSeenFilterKey(filterKey);
    setPage(1);
  }

  const projectsQuery = useProjects({
    status: (status || undefined) as import("@/types/api").ProjectStatus | undefined,
    priority: (priority || undefined) as import("@/types/api").Priority | undefined,
    q: debouncedSearch.trim() || undefined,
    page,
    page_size: PAGE_SIZE,
  });

  const queryClient = useQueryClient();
  // Per-card busy tracking (Batch 6 §7): `archive.isPending` is global and
  // spun every card's kebab while one mutation was in flight; only the
  // pending project's card should show the busy state.
  const [archiveBusyId, setArchiveBusyId] = useState<number | null>(null);
  const archive = useMutation({
    mutationFn: ({ id, archived }: { id: number; archived: boolean }) =>
      api.projects.archive(id, archived),
    onMutate: ({ id }) => setArchiveBusyId(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      toast.success("Project updated");
    },
    onError: (error: ApiError) => toast.error("Could not update project", error.message),
    onSettled: () => setArchiveBusyId(null),
  });
  const deleteProject = useMutation({
    mutationFn: (id: number) => api.projects.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      toast.success("Project deleted");
      setPendingDelete(null);
    },
    onError: (error: ApiError) => toast.error("Could not delete project", error.message),
  });

  const roleFor = (project: Project) => effectiveProjectRole(project, user?.id);

  const applySearch = (value: string) => {
    setSearch(value);
    clearSearchTimer();
    searchTimerRef.current = window.setTimeout(() => setDebouncedSearch(value), 300);
  };

  return (
    <>
      <PageHeader
        title="Projects"
        description="Everything you own or have been invited to."
        actions={
          <>
            <Segmented
              label="Project layout"
              value={view}
              onChange={(value) => setView(value)}
              options={[
                {
                  value: "grid",
                  label: "Grid",
                  icon: <Icon icon={LayoutGrid} className="h-4 w-4" />,
                },
                {
                  value: "list",
                  label: "List",
                  icon: <Icon icon={List} className="h-4 w-4" />,
                },
              ]}
            />
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn btn-primary"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New project
            </button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-60">
          <Icon
            icon={Search}
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
          />
          <Input
            value={search}
            onChange={(event) => applySearch(event.target.value)}
            placeholder="Search name or description…"
            aria-label="Search projects"
            className="pl-9"
          />
        </div>
        <Select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          aria-label="Filter by status"
          className="w-auto"
        >
          <option value="">All statuses</option>
          {PROJECT_STATUSES.map((value) => (
            <option key={value} value={value}>
              {PROJECT_STATUS_LABELS[value]}
            </option>
          ))}
        </Select>
        <Select
          value={priority}
          onChange={(event) => setPriority(event.target.value)}
          aria-label="Filter by priority"
          className="w-auto"
        >
          <option value="">All priorities</option>
          {PRIORITIES.map((value) => (
            <option key={value} value={value}>
              {PRIORITY_LABELS[value]}
            </option>
          ))}
        </Select>
        {(status || priority || search) && (
          <button
            type="button"
            className="btn btn-ghost text-ui"
            onClick={() => {
              clearSearchTimer();
              setStatus("");
              setPriority("");
              setSearch("");
              setDebouncedSearch("");
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {projectsQuery.isLoading &&
        (view === "grid" ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <SkeletonCard key={index} />
            ))}
          </div>
        ) : (
          <SkeletonRows rows={6} />
        ))}

      {projectsQuery.isError && (
        <ErrorState
          title="Projects could not be loaded"
          message={projectsQuery.error instanceof Error ? projectsQuery.error.message : undefined}
          onRetry={() => void projectsQuery.refetch()}
          retrying={projectsQuery.isFetching}
        />
      )}

      {projectsQuery.data && projectsQuery.data.items.length === 0 && (
        <EmptyState
          title="No projects match your filters"
          description="Create a project or loosen the filters above."
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn btn-primary"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create a project
            </button>
          }
        />
      )}

      {projectsQuery.data && projectsQuery.data.items.length > 0 && (
        <div className={view === "grid" ? "grid gap-4 sm:grid-cols-2 xl:grid-cols-3" : "grid gap-3"}>
          {projectsQuery.data.items.map((project) => {
            const role = roleFor(project);
            const shared = {
              key: project.id,
              project,
              canManage: canEditProject(role),
              canDelete: canDeleteProject(role),
              busy: archiveBusyId === project.id,
              onArchive: (archived: boolean) =>
                archive.mutate({ id: project.id, archived }),
              onDelete: () => setPendingDelete(project),
            };
            return view === "grid" ? (
              <ProjectCard {...shared} />
            ) : (
              <ProjectListRow {...shared} />
            );
          })}
        </div>
      )}

      {projectsQuery.data && projectsQuery.data.total > PAGE_SIZE && (
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={projectsQuery.data.total}
          onPageChange={setPage}
        />
      )}

      <ProjectFormModal open={createOpen} onClose={() => setCreateOpen(false)} />

      <ConfirmDialog
        open={pendingDelete !== null}
        title={`Delete “${pendingDelete?.name ?? ""}”?`}
        description="This permanently removes the project and all of its tasks, comments and attachments."
        confirmLabel="Delete project"
        busy={deleteProject.isPending}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteProject.mutate(pendingDelete.id);
        }}
      />
    </>
  );
}
