"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { PageHeader } from "@/components/shell/Blocks";
import { TaskCard } from "@/components/tasks/TaskCard";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui/States";
import { Icon } from "@/components/ui/Icon";
import { CountChip } from "@/components/ui/Badge";
import { Pagination } from "@/components/ui/Tabs";
import { useProjects } from "@/hooks/useProjects";
import { useTasks } from "@/hooks/useTasks";
import { cn } from "@/utils/cn";
import { COLUMN_TITLES, KANBAN_COLUMNS } from "@/utils/kanban";
import type { TaskStatus } from "@/types/api";

const PAGE_SIZE = 20; // API default for /api/tasks

export function SearchView() {
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get("q") ?? "";
  const [draft, setDraft] = useState(q);
  const [page, setPage] = useState(1);

  const [statuses, setStatuses] = useState<TaskStatus[]>([]);

  // Keep the input draft in sync with the URL (back/forward navigation, or a
  // search submitted from the topbar while this view is mounted), and reset
  // pagination when the query or filters change. Both are adjusted during
  // render (the "state from props" pattern, not effects) so the first paint
  // after a URL change is already correct.
  const [seenQ, setSeenQ] = useState(q);
  if (seenQ !== q) {
    setSeenQ(q);
    setDraft(q);
  }
  const filterKey = `${q}|${statuses.join(",")}`;
  const [seenFilterKey, setSeenFilterKey] = useState(filterKey);
  if (seenFilterKey !== filterKey) {
    setSeenFilterKey(filterKey);
    setPage(1);
  }

  const filters = {
    q: q || undefined,
    status: statuses.length > 0 && statuses.length < KANBAN_COLUMNS.length ? statuses : undefined,
    page,
    page_size: PAGE_SIZE,
  };
  const tasksQuery = useTasks(filters);
  const projectsQuery = useProjects();

  const tasks = tasksQuery.data?.items ?? [];
  const total = tasksQuery.data?.total ?? 0;
  const projectNames = new Map(
    (projectsQuery.data?.items ?? []).map((p) => [p.id, p.name]),
  );

  const grouped = new Map<number, typeof tasks>();
  for (const task of tasks) {
    const bucket = grouped.get(task.project_id) ?? [];
    bucket.push(task);
    grouped.set(task.project_id, bucket);
  }

  // Per-status counts for the filter chips, honest about their scope: only
  // shown on the unfiltered query (the API has no count endpoint, so anything
  // else would be a lie once a filter narrows the result set).
  const countsByStatus = new Map<TaskStatus, number>();
  if (statuses.length === 0) {
    for (const task of tasks) {
      countsByStatus.set(task.status, (countsByStatus.get(task.status) ?? 0) + 1);
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    router.replace(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : "/search");
  };

  // Instant search (plan §4.13): the URL is the query state, so typing pushes
  // a debounced replace — Enter still submits immediately.
  const debounceRef = useRef<number | null>(null);
  useEffect(() => {
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    if (draft === q) return;
    debounceRef.current = window.setTimeout(() => {
      const trimmed = draft.trim();
      router.replace(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : "/search");
    }, 300);
    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
  }, [draft, q, router]);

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
            ? `${total} result${total === 1 ? "" : "s"} for “${q}”`
            : "Search across every project you have access to."
        }
      />

      <form onSubmit={submit} className="mb-4" role="search">
        <div className="relative w-80 max-w-full">
          <Icon
            icon={Search}
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
          />
          <input
            type="search"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Title, description or tag…"
            aria-label="Search tasks"
            className="field-input h-9 py-0 pl-9"
            autoFocus
          />
        </div>
      </form>

      <div className="mb-5 flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
        {KANBAN_COLUMNS.map((status) => {
          const on = statuses.includes(status);
          const count = countsByStatus.get(status);
          return (
            <button
              key={status}
              type="button"
              aria-pressed={on}
              onClick={() => toggleStatus(status)}
              className={cn(
                "inline-flex h-6 items-center gap-1.5 rounded-sm border px-2.5 text-caption font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                on
                  ? "border-accent-soft-2 bg-accent-soft text-accent-strong"
                  : "border-line bg-surface text-ink-2 hover:bg-surface-2",
              )}
            >
              {COLUMN_TITLES[status]}
              {count !== undefined && count > 0 && <CountChip>{count}</CountChip>}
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
              {/* Sticky 11px group header (plan §4.13). */}
              <div className="sticky top-14 z-10 -mx-1 flex items-baseline justify-between gap-2 bg-canvas px-1 py-1.5">
                <h2 className="truncate text-micro font-semibold text-ink-2">
                  <Link
                    href={`/projects/${projectId}`}
                    className="hover:text-accent-strong"
                  >
                    {projectNames.get(projectId) ?? `Project ${projectId}`}
                  </Link>
                </h2>
                <span className="num text-micro text-ink-3">{items.length}</span>
              </div>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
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

      {total > PAGE_SIZE && (
        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
      )}
    </>
  );
}