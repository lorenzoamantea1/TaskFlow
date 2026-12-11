"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { PageHeader } from "@/components/shell/Blocks";
import { TaskCard } from "@/components/tasks/TaskCard";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui/States";
import { Icon } from "@/components/ui/Icon";
import { Pagination } from "@/components/ui/Tabs";
import { Select } from "@/components/ui/Field";
import { useProjectNames, useProjects } from "@/hooks/useProjects";
import { useTasks } from "@/hooks/useTasks";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { cn } from "@/utils/cn";
import { COLUMN_TITLES, KANBAN_COLUMNS } from "@/utils/kanban";
import { PRIORITY_DOT, PRIORITY_LABELS } from "@/utils/labels";
import {
  PRIORITIES,
  type Priority,
  type SortOrder,
  type TaskSortField,
  type TaskStatus,
} from "@/types/api";

const PAGE_SIZE = 20; // API default for /api/tasks

/** Projects per page for the filter select + group labels (bug fix: the API
 *  default of 20 left users with more projects on "Project {id}" fallbacks). */
const PROJECTS_PAGE_SIZE = 100;

const SORT_FIELDS: { value: TaskSortField; label: string }[] = [
  { value: "created_at", label: "Created date" },
  { value: "updated_at", label: "Updated date" },
  { value: "due_date", label: "Due date" },
  { value: "priority", label: "Priority" },
  { value: "title", label: "Title" },
];

/** Keep only the known values of a csv param, in the canonical order. */
function parseCsv<T extends string>(value: string | null, allowed: readonly T[]): T[] {
  if (!value) return [];
  const requested = new Set(value.split(","));
  return allowed.filter((item) => requested.has(item));
}

/** Chip styling shared by the status / priority / overdue toggles. */
function chipClass(active: boolean): string {
  return cn(
    "inline-flex h-7 items-center gap-1.5 rounded-sm border px-2.5 text-caption font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    active
      ? "border-accent-soft-2 bg-accent-soft text-accent-strong"
      : "border-line bg-surface text-ink-2 hover:bg-surface-2",
  );
}

export function SearchView() {
  const params = useSearchParams();
  const router = useRouter();

  // The URL is the single source of truth for every filter (plan §4.13):
  // dashboard deep links (?overdue=1, ?status=..., ?project_id=...,
  // ?assignee_id=..., ?q=...) and back/forward all flow through here.
  const q = params.get("q") ?? "";
  const statuses = parseCsv(params.get("status"), KANBAN_COLUMNS);
  const projectId = params.get("project_id") ?? "";
  const assigneeId = params.get("assignee_id") ?? "";
  const priorities = parseCsv(params.get("priority"), PRIORITIES);
  const dueAfter = params.get("due_after") ?? "";
  const dueBefore = params.get("due_before") ?? "";
  const overdue = params.get("overdue") === "1";
  const sort = params.get("sort") ?? "";
  const order = params.get("order") ?? "";

  const [draft, setDraft] = useState(q);
  const [page, setPage] = useState(1);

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
  const filterKey = params.toString();
  const [seenFilterKey, setSeenFilterKey] = useState(filterKey);
  if (seenFilterKey !== filterKey) {
    setSeenFilterKey(filterKey);
    setPage(1);
  }

  /** Merge filter updates into the current query string and replace the URL.
   *  Empty/null values delete the param; unrelated params are preserved. */
  const updateParams = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    const query = next.toString();
    router.replace(query ? `/search?${query}` : "/search");
  };

  const filters = {
    q: q || undefined,
    status:
      statuses.length > 0 && statuses.length < KANBAN_COLUMNS.length
        ? statuses
        : undefined,
    project_id: projectId ? Number(projectId) : undefined,
    assignee_id:
      assigneeId === "none"
        ? ("none" as const)
        : assigneeId
          ? Number(assigneeId)
          : undefined,
    priority: priorities.length > 0 ? priorities : undefined,
    due_after: dueAfter || undefined,
    due_before: dueBefore || undefined,
    overdue: overdue || undefined,
    sort: (sort || undefined) as TaskSortField | undefined,
    order: (order || undefined) as SortOrder | undefined,
    page,
    page_size: PAGE_SIZE,
  };
  const tasksQuery = useTasks(filters);
  const projectsQuery = useProjects({ page_size: PROJECTS_PAGE_SIZE });

  const tasks = tasksQuery.data?.items ?? [];
  const total = tasksQuery.data?.total ?? 0;
  const projectItems = projectsQuery.data?.items;
  const projectNames = useProjectNames();

  // Assignee candidates: there is no user-directory endpoint, so derive them
  // from the union of members across the user's accessible projects (deduped
  // by id) — the same projects query the filter select uses.
  const assigneeCandidates = useMemo(() => {
    const byId = new Map<number, { id: number; username: string }>();
    for (const project of projectItems ?? []) {
      for (const member of project.members) {
        if (!byId.has(member.user_id)) {
          byId.set(member.user_id, { id: member.user_id, username: member.username });
        }
      }
    }
    return [...byId.values()].sort((a, b) => a.username.localeCompare(b.username));
  }, [projectItems]);

  const grouped = new Map<number, typeof tasks>();
  for (const task of tasks) {
    const bucket = grouped.get(task.project_id) ?? [];
    bucket.push(task);
    grouped.set(task.project_id, bucket);
  }

  const hasFilters =
    q !== "" ||
    statuses.length > 0 ||
    projectId !== "" ||
    assigneeId !== "" ||
    priorities.length > 0 ||
    dueAfter !== "" ||
    dueBefore !== "" ||
    overdue ||
    sort !== "" ||
    order !== "";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    updateParams({ q: draft.trim() || null });
  };

  // Instant search (plan §4.13): the URL is the query state, so typing pushes
  // a debounced replace — Enter still submits immediately. Other filters are
  // preserved because updateParams merges into the live query string.
  const [debouncedDraft, , resetDraft] = useDebouncedValue(draft);
  useEffect(() => {
    if (debouncedDraft === q) return;
    updateParams({ q: debouncedDraft.trim() || null });
    // updateParams closes over `params`; re-running on every params change
    // keeps the pending update pointed at the freshest query string.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedDraft, q, params, router]);

  const toggleStatus = (status: TaskStatus) => {
    const next = statuses.includes(status)
      ? statuses.filter((s) => s !== status)
      : parseCsv(`${params.get("status") ?? ""},${status}`, KANBAN_COLUMNS);
    updateParams({ status: next.length > 0 ? next.join(",") : null });
  };

  const togglePriority = (priority: Priority) => {
    const next = priorities.includes(priority)
      ? priorities.filter((p) => p !== priority)
      : parseCsv(`${params.get("priority") ?? ""},${priority}`, PRIORITIES);
    updateParams({ priority: next.length > 0 ? next.join(",") : null });
  };

  const clearFilters = () => {
    // Cancel the pending debounce and commit "" immediately (audit-6 F1):
    // otherwise the instant-search effect below sees debouncedDraft !== q
    // and re-adds the cleared query to the URL — Clear would silently fail
    // to clear the text search.
    setDraft("");
    resetDraft("");
    updateParams({
      q: null,
      status: null,
      project_id: null,
      assignee_id: null,
      priority: null,
      due_after: null,
      due_before: null,
      overdue: null,
      sort: null,
      order: null,
    });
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

      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
        {KANBAN_COLUMNS.map((status) => {
          const on = statuses.includes(status);
          return (
            <button
              key={status}
              type="button"
              aria-pressed={on}
              onClick={() => toggleStatus(status)}
              className={chipClass(on)}
            >
              {COLUMN_TITLES[status]}
            </button>
          );
        })}
      </div>

      {/* Full filter matrix (spec §7.3) — every control writes to the URL, so
          filters are shareable/deep-linkable and the server does the work. */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Select
          aria-label="Filter by project"
          value={projectId}
          onChange={(event) => updateParams({ project_id: event.target.value || null })}
          className="h-8 w-auto py-0 text-caption"
        >
          <option value="">All projects</option>
          {(projectItems ?? []).map((project) => (
            <option key={project.id} value={String(project.id)}>
              {project.name}
            </option>
          ))}
        </Select>

        <Select
          aria-label="Filter by assignee"
          value={assigneeId}
          onChange={(event) => updateParams({ assignee_id: event.target.value || null })}
          className="h-8 w-auto py-0 text-caption"
        >
          <option value="">Any assignee</option>
          <option value="none">Unassigned</option>
          {assigneeCandidates.map((user) => (
            <option key={user.id} value={String(user.id)}>
              {user.username}
            </option>
          ))}
        </Select>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by priority">
          {PRIORITIES.map((priority) => {
            const on = priorities.includes(priority);
            return (
              <button
                key={priority}
                type="button"
                aria-pressed={on}
                onClick={() => togglePriority(priority)}
                className={chipClass(on)}
              >
                <span
                  aria-hidden="true"
                  className={cn("h-1.5 w-1.5 shrink-0 rounded-full", PRIORITY_DOT[priority])}
                />
                {PRIORITY_LABELS[priority]}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-pressed={overdue}
          onClick={() => updateParams({ overdue: overdue ? null : "1" })}
          className={chipClass(overdue)}
        >
          Overdue only
        </button>

        <label className="flex items-center gap-1.5 text-caption text-ink-3">
          Due after
          <input
            type="date"
            value={dueAfter}
            aria-label="Due after"
            onChange={(event) => updateParams({ due_after: event.target.value || null })}
            className="field-input num h-8 w-auto py-0 text-caption"
          />
        </label>
        <label className="flex items-center gap-1.5 text-caption text-ink-3">
          Due before
          <input
            type="date"
            value={dueBefore}
            aria-label="Due before"
            onChange={(event) => updateParams({ due_before: event.target.value || null })}
            className="field-input num h-8 w-auto py-0 text-caption"
          />
        </label>

        <Select
          aria-label="Sort by"
          value={sort}
          onChange={(event) => updateParams({ sort: event.target.value || null })}
          className="h-8 w-auto py-0 text-caption"
        >
          <option value="">Sort: default</option>
          {SORT_FIELDS.map((field) => (
            <option key={field.value} value={field.value}>
              {field.label}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Sort direction"
          value={order}
          onChange={(event) => updateParams({ order: event.target.value || null })}
          className="h-8 w-auto py-0 text-caption"
        >
          <option value="">Direction: default</option>
          <option value="asc">Ascending</option>
          <option value="desc">Descending</option>
        </Select>

        {hasFilters && (
          <button type="button" className="btn btn-ghost text-ui" onClick={clearFilters}>
            <X className="h-4 w-4" aria-hidden="true" />
            Clear filters
          </button>
        )}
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
          description="Try fewer words, or clear the filters above."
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
                {/* Same "N shown" convention as the project-detail tab chips. */}
                <span className="num text-micro text-ink-3">
                  {items.length} shown
                </span>
              </div>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                {items.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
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