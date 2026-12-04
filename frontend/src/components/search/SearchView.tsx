"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { PageHeader } from "@/components/shell/Blocks";
import { TaskCard } from "@/components/tasks/TaskCard";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui/States";
import { useProjects } from "@/hooks/useProjects";
import { useTasks } from "@/hooks/useTasks";
import { cn } from "@/utils/cn";
import { COLUMN_TITLES, KANBAN_COLUMNS } from "@/utils/kanban";
import type { TaskStatus } from "@/types/api";

export function SearchView() {
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get("q") ?? "";
  const [draft, setDraft] = useState(q);

  const [statuses, setStatuses] = useState<TaskStatus[]>([]);

  const filters = {
    q: q || undefined,
    status: statuses.length > 0 && statuses.length < KANBAN_COLUMNS.length ? statuses : undefined,
  };
  const tasksQuery = useTasks(filters);
  const projectsQuery = useProjects();

  const tasks = tasksQuery.data?.items ?? [];
  const projectNames = new Map(
    (projectsQuery.data?.items ?? []).map((p) => [p.id, p.name]),
  );

  const grouped = new Map<number, typeof tasks>();
  for (const task of tasks) {
    const bucket = grouped.get(task.project_id) ?? [];
    bucket.push(task);
    grouped.set(task.project_id, bucket);
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    router.replace(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : "/search");
  };

  const toggleStatus = (status: TaskStatus) => {
    setStatuses((current) =>
      current.includes(status)
        ? current.filter((s) => s !== status)
        : [...current, status],
    );
  };

  return (
    <>
      <PageHeader
        title="Search tasks"
        description={
          q
            ? `${tasksQuery.data?.total ?? 0} result${tasksQuery.data?.total === 1 ? "" : "s"} for “${q}”`
            : "Search across every project you have access to."
        }
      />

      <form onSubmit={submit} className="mb-4 flex gap-2" role="search">
        <div className="relative w-full max-w-xl">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Title, description or tag…"
            aria-label="Search tasks"
            className="field-input pl-9"
            autoFocus
          />
        </div>
        <button type="submit" className="btn btn-primary">
          Search
        </button>
      </form>

      <div className="mb-5 flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
        {KANBAN_COLUMNS.map((status) => {
          const on = statuses.includes(status);
          return (
            <button
              key={status}
              type="button"
              aria-pressed={on}
              onClick={() => toggleStatus(status)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition-colors",
                on
                  ? "bg-slate-900 text-slate-50 ring-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:ring-slate-100"
                  : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-400 dark:ring-slate-700 dark:hover:bg-slate-800",
              )}
            >
              {COLUMN_TITLES[status]}
            </button>
          );
        })}
      </div>

      {tasksQuery.isPending ? (
        <div className="space-y-3">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : tasksQuery.isError ? (
        <ErrorState title="Search failed" onRetry={() => tasksQuery.refetch()} />
      ) : tasks.length === 0 ? (
        <EmptyState
          icon={<Search className="h-6 w-6" aria-hidden="true" />}
          title={q ? `No tasks match “${q}”` : "Nothing to search yet"}
          description="Try fewer words, or clear the status filters."
        />
      ) : (
        <div className="space-y-6">
          {[...grouped.entries()].map(([projectId, items]) => (
            <section key={projectId}>
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Link
                    href={`/projects/${projectId}`}
                    className="hover:text-indigo-600 dark:hover:text-indigo-300"
                  >
                    {projectNames.get(projectId) ?? `Project ${projectId}`}
                  </Link>
                </h2>
                <span className="num text-slate-400">{items.length}</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    compact
                    href={`/projects/${task.project_id}/tasks/${task.id}`}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
