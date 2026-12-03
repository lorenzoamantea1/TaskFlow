"use client";

import { useMemo, useState } from "react";
import { LayoutGrid, List, Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/shell/Blocks";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { ProjectFormModal } from "@/components/projects/ProjectFormModal";
import { ConfirmDialog } from "@/components/ui/Modal";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui/States";
import { Select, Input } from "@/components/ui/Field";
import { Tabs } from "@/components/ui/Tabs";
import {
  useArchiveProject,
  useDeleteProject,
  useProjects,
} from "@/hooks/useProjects";
import { useAuthStore } from "@/stores/auth";
import { useSettingsStore } from "@/stores/settings";
import { effectiveProjectRole, canDeleteProject, canEditProject } from "@/utils/rbac";
import { PRIORITIES, PROJECT_STATUSES, type Project } from "@/types/api";
import { PRIORITY_LABELS, PROJECT_STATUS_LABELS } from "@/utils/labels";

export function ProjectsView() {
  const user = useAuthStore((state) => state.user);
  const view = useSettingsStore((state) => state.projectsView);
  const setView = useSettingsStore((state) => state.setProjectsView);

  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Project | null>(null);

  const searchTimer = useMemo(
    () => ({
      set: (value: string) => {
        setSearch(value);
        return value;
      },
    }),
    [],
  );

  const projectsQuery = useProjects({
    status: status || undefined,
    priority: priority || undefined,
    q: debouncedSearch.trim() || undefined,
    page_size: 50,
  });

  const deleteProject = useDeleteProject(0);
  const archive = useArchiveProject(0);

  const roleFor = (project: Project) => effectiveProjectRole(project, user?.id);

  const applySearch = (value: string) => {
    searchTimer.set(value);
    window.setTimeout(() => setDebouncedSearch(value), 300);
  };

  return (
    <>
      <PageHeader
        title="Projects"
        description="Everything you own or have been invited to."
        actions={
          <>
            <Tabs
              value={view}
              onChange={(value) => setView(value)}
              tabs={[
                { value: "grid", label: "Grid" },
                { value: "list", label: "List" },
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
        <div className="relative min-w-56 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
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
            className="btn btn-ghost text-sm"
            onClick={() => {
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

      {projectsQuery.isLoading && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <SkeletonCard key={index} />
          ))}
        </div>
      )}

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
              New project
            </button>
          }
        />
      )}

      {projectsQuery.data && projectsQuery.data.items.length > 0 && (
        <div
          className={
            view === "grid"
              ? "grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
              : "grid gap-3"
          }
        >
          {projectsQuery.data.items.map((project) => {
            const role = roleFor(project);
            return (
              <ProjectCard
                key={project.id}
                project={project}
                canManage={canEditProject(role)}
                canDelete={canDeleteProject(role)}
                busy={archive.isPending}
                onArchive={(archived) => {
                  const mutation = useArchiveProjectMutation(project.id, archived);
                  mutation.mutate(archived);
                }}
                onDelete={() => setPendingDelete(project)}
              />
            );
          })}
        </div>
      )}

      <p className="mt-4 text-xs text-slate-400">
        {projectsQuery.data ? `${projectsQuery.data.total} project(s)` : ""}
      </p>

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
          useDeleteProjectMutation(pendingDelete.id);
        }}
      />
    </>
  );
}

/* Helpers kept outside React to satisfy hook rules — see hook factory below. */
function useArchiveProjectMutation(projectId: number, archived: boolean) {
  return useArchiveProject(projectId);
}

function useDeleteProjectMutation(projectId: number) {
  const mutation = useDeleteProject(projectId);
  mutation.mutate();
  return mutation;
}
