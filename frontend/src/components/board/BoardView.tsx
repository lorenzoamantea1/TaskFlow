"use client";

import {
  cloneElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  DragDropContext,
  Draggable,
  Droppable,
  type DropResult,
} from "@hello-pangea/dnd";
import { ArrowLeft, GripVertical, Plus } from "lucide-react";
import { PageHeader } from "@/components/shell/Blocks";
import { TaskCard } from "@/components/tasks/TaskCard";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { CountChip } from "@/components/ui/Badge";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Input, Select } from "@/components/ui/Field";
import { useProject, useProjectTags } from "@/hooks/useProjects";
import { useDuplicateTask, useMoveTask, useProjectTasks } from "@/hooks/useTasks";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useAuthStore } from "@/stores/auth";
import { effectiveProjectRole, canEditTasks } from "@/utils/rbac";
import { resourceErrorMessage } from "@/utils/errors";
import {
  COLUMN_TITLES,
  KANBAN_COLUMNS,
  filterBoardTasks,
  groupTasksByStatus,
} from "@/utils/kanban";
import { PRIORITIES, type Priority, type Task, type TaskStatus } from "@/types/api";
import { PRIORITY_LABELS, STATUS_DOT } from "@/utils/labels";
import { cn } from "@/utils/cn";

// One-line keyboard hint per session (plan §6.4): discoverability without
// permanent chrome. sessionStorage, not localStorage — the hint is per visit.
const BOARD_HINT_KEY = "taskflow:board-hint";

// Board search debounce (IMPROVEMENT_PLAN 4.7b): the input stays controlled
// and instant; only the applied filter trails, mirroring ProjectsView's 300 ms
// pattern — a keystroke no longer re-renders every card mid-typing.
const BOARD_SEARCH_DEBOUNCE_MS = 300;

// Huge-board render cap (IMPROVEMENT_PLAN 4.8): a column renders at most this
// many cards until the user expands it. The cap slices a PREFIX of the
// position-sorted column, so visible-card indices still line up with the full
// column and onDragEnd's id-based drop resolution is unaffected.
const COLUMN_RENDER_CAP = 50;

export function BoardView() {
  const params = useParams<{ id: string }>();
  const projectId = Number(params.id);
  const safeProjectId = Number.isFinite(projectId) ? projectId : null;
  const router = useRouter();
  const searchParams = useSearchParams();
  const user = useAuthStore((state) => state.user);

  const projectQuery = useProject(safeProjectId);
  const tasksQuery = useProjectTasks(safeProjectId);
  const tagsQuery = useProjectTags(safeProjectId);
  const move = useMoveTask();
  const duplicate = useDuplicateTask();

  const project = projectQuery.data;
  const role = effectiveProjectRole(project, user?.id);
  const canDrag = canEditTasks(role);

  // Batch 6 §8: filters initialize from the board URL so refresh/share
  // preserves them; an effect below writes every applied change back with
  // router.replace (no history spam, no scroll jump).
  const [q, setQ] = useState(() => searchParams.get("q") ?? "");
  // The debounced twin of `q` — the ONLY value filtering reads (4.7b). It
  // seeds from `q` (itself seeded from the URL) so a shared link filters on
  // first paint and typing settles 300 ms after the last keystroke.
  const [debouncedQ, flushQ] = useDebouncedValue(q, BOARD_SEARCH_DEBOUNCE_MS);
  const [priority, setPriority] = useState<"" | Priority>(() => {
    const value = searchParams.get("priority");
    return value !== null && (PRIORITIES as readonly string[]).includes(value)
      ? (value as Priority)
      : "";
  });
  const [assigneeId, setAssigneeId] = useState<"all" | "none" | number>(() => {
    const value = searchParams.get("assignee");
    if (value === "none") return "none";
    if (value !== null && value !== "" && Number.isFinite(Number(value))) {
      return Number(value);
    }
    return "all";
  });
  const [tag, setTag] = useState(() => searchParams.get("tag") ?? "");
  const [overdueOnly, setOverdueOnly] = useState(
    () => searchParams.get("overdue") === "1",
  );
  const [addIn, setAddIn] = useState<TaskStatus | null>(null);
  const [showHint, setShowHint] = useState(false);
  // Per-column "Show all" expansion for the huge-board render cap (4.8).
  const [expandedColumns, setExpandedColumns] = useState<
    Partial<Record<TaskStatus, boolean>>
  >({});

  // Batch 6 §8: applied filters are mirrored into the URL (replace, not push —
  // filter churn must not flood the history stack, and `scroll: false` keeps
  // the viewport put). The DEBOUNCED q is what lands in the URL, matching the
  // value filtering actually reads.
  useEffect(() => {
    const next = new URLSearchParams();
    if (debouncedQ) next.set("q", debouncedQ);
    if (priority) next.set("priority", priority);
    if (assigneeId !== "all") next.set("assignee", String(assigneeId));
    if (tag) next.set("tag", tag);
    if (overdueOnly) next.set("overdue", "1");
    const nextQuery = next.toString();
    if (nextQuery === searchParams.toString()) return;
    const base = `/projects/${params.id}/board`;
    router.replace(nextQuery ? `${base}?${nextQuery}` : base, { scroll: false });
  }, [
    debouncedQ,
    priority,
    assigneeId,
    tag,
    overdueOnly,
    router,
    params.id,
    searchParams,
  ]);

  // Batch 6 §4: kebab Duplicate on board cards. `mutate` is referentially
  // stable across renders (react-query memoizes it on the observer), so this
  // callback keeps its identity and the memoized TaskCard skips untouched
  // cards (4.7b).
  const { mutate: mutateDuplicate } = duplicate;
  const handleDuplicate = useCallback(
    (task: Task) => {
      mutateDuplicate(task.id, {
        onSuccess: (copy) =>
          router.push(`/projects/${copy.project_id}/tasks/${copy.id}`),
      });
    },
    [mutateDuplicate, router],
  );

  // Deferred one tick: the hint must not exist in the server render or the
  // first client paint (hydration safety), and react-hooks forbids a
  // synchronous setState in the effect body — so arm it from a callback.
  // The session flag is written when the hint actually shows, never in the
  // effect body: StrictMode's mount→cleanup→mount cycle would otherwise
  // burn the flag on the pass whose timeout gets cleared.
  useEffect(() => {
    let id = 0;
    try {
      if (!sessionStorage.getItem(BOARD_HINT_KEY)) {
        id = window.setTimeout(() => {
          setShowHint(true);
          try {
            sessionStorage.setItem(BOARD_HINT_KEY, "1");
          } catch {
            // Storage unavailable mid-flight: show the hint anyway.
          }
        }, 0);
      }
    } catch {
      // Storage unavailable (private mode): skip the hint, keep the board.
    }
    return () => window.clearTimeout(id);
  }, []);

  const filtered = useMemo(
    () =>
      filterBoardTasks(tasksQuery.data ?? [], {
        // `q` stays the instant input value; filtering only ever reads the
        // debounced copy (4.7b).
        q: debouncedQ || undefined,
        priority: priority ? [priority] : undefined,
        assigneeId,
        tag: tag || undefined,
        showOverdueOnly: overdueOnly,
      }),
    [tasksQuery.data, debouncedQ, priority, assigneeId, tag, overdueOnly],
  );
  const columns = useMemo(() => groupTasksByStatus(filtered), [filtered]);

  // Edge-fade affordance for the horizontal scroller: each side fades only
  // while content exists beyond it, so a clipped 5th column reads as "scroll
  // me" instead of a layout bug. Recomputed on scroll, on scroller resize,
  // and whenever the column set changes (filters, add/move/duplicate).
  const boardScrollRef = useRef<HTMLDivElement>(null);
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });
  const updateScrollEdges = useCallback(() => {
    const el = boardScrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setScrollEdges({
      left: el.scrollLeft > 4,
      right: el.scrollLeft < maxScroll - 4,
    });
  }, []);
  useEffect(() => {
    updateScrollEdges();
    const el = boardScrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateScrollEdges);
    ro.observe(el);
    return () => ro.disconnect();
  }, [updateScrollEdges, tasksQuery.data, columns]);

  const onDragEnd = (result: DropResult) => {
    const { source, destination } = result;
    if (!destination) return;
    const sourceColumn = columns[source.droppableId as TaskStatus] ?? [];
    const movedTask = sourceColumn[source.index];
    if (!movedTask) return;
    if (source.droppableId === destination.droppableId && source.index === destination.index) {
      return;
    }

    // Resolve the drop to task IDs, not indices: with filters active the
    // rendered columns hide cards, so a raw destination index would point at
    // the wrong slot in the unfiltered board (and PATCH the wrong task).
    const destinationColumn = columns[destination.droppableId as TaskStatus] ?? [];
    const visibleDestination =
      source.droppableId === destination.droppableId
        ? destinationColumn.filter((task) => task.id !== movedTask.id)
        : destinationColumn;
    const insertAt = Math.max(0, Math.min(destination.index, visibleDestination.length));
    move.mutate({
      projectId,
      target: {
        taskId: movedTask.id,
        status: destination.droppableId as TaskStatus,
        beforeId: insertAt > 0 ? visibleDestination[insertAt - 1].id : null,
        afterId: insertAt < visibleDestination.length ? visibleDestination[insertAt].id : null,
      },
    });
  };

  if (projectQuery.isLoading) {
    return (
      <div className="flex gap-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="skeleton h-64 w-[85vw] shrink-0 rounded-md lg:w-72" />
        ))}
      </div>
    );
  }

  if (projectQuery.isError || !project) {
    return (
      <ErrorState
        title="Board unavailable"
        message={
          resourceErrorMessage(projectQuery.error, "project")
        }
        onRetry={() => void projectQuery.refetch()}
        retrying={projectQuery.isFetching}
      />
    );
  }

  const filtersActive = Boolean(q || priority || assigneeId !== "all" || tag || overdueOnly);

  return (
    <>
      <PageHeader
        title={project.name}
        description="Drag cards between columns to update status and order."
        breadcrumbs={
          <>
            <Link href="/projects" className="transition-colors hover:text-ink-1">
              Projects
            </Link>
            <span className="mx-1">/</span>
            <Link href={`/projects/${project.id}`} className="transition-colors hover:text-ink-1">
              {project.name}
            </Link>
          </>
        }
        actions={
          <Link href={`/projects/${project.id}`} className="btn btn-secondary">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Project overview
          </Link>
        }
      />

      {/* Filter toolbar: one quiet row; the chrome labels itself, no kicker (§6.2). */}
      <div className="relative mb-3 overflow-hidden rounded-md border border-line bg-surface">
        <div className="flex min-h-12 flex-wrap items-center gap-2 px-3 py-2">
          <Input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="Search tasks…"
            aria-label="Search tasks"
            className="w-52"
          />
          <Select
            value={priority}
            onChange={(event) => setPriority(event.target.value as "" | Priority)}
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
          <Select
            value={String(assigneeId)}
            onChange={(event) =>
              setAssigneeId(
                event.target.value === "all" || event.target.value === "none"
                  ? (event.target.value as "all" | "none")
                  : Number(event.target.value),
              )
            }
            aria-label="Filter by assignee"
            className="w-auto"
          >
            <option value="all">All assignees</option>
            <option value="none">Unassigned</option>
            {project.members.map((member) => (
              <option key={member.user_id} value={member.user_id}>
                {member.username}
              </option>
            ))}
          </Select>
          <Select
            value={tag}
            onChange={(event) => setTag(event.target.value)}
            aria-label="Filter by tag"
            className="w-auto"
          >
            <option value="">All tags</option>
            {(tagsQuery.data?.items ?? []).map((item) => (
              <option key={item.id} value={item.name}>
                #{item.name}
              </option>
            ))}
          </Select>
          <button
            type="button"
            aria-pressed={overdueOnly}
            onClick={() => setOverdueOnly((value) => !value)}
            className={cn(
              "h-7 shrink-0 rounded-full border px-2.5 text-caption font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              overdueOnly
                ? "border-accent/40 bg-accent-soft text-accent-strong"
                : "border-line bg-surface text-ink-3 hover:bg-surface-2 hover:text-ink-2",
            )}
          >
            Overdue only
          </button>
          {filtersActive && (
            <button
              type="button"
              className="btn btn-ghost text-caption"
              onClick={() => {
                setQ("");
                flushQ();
                setPriority("");
                setAssigneeId("all");
                setTag("");
                setOverdueOnly(false);
              }}
            >
              Clear
            </button>
          )}
          {tasksQuery.data && (
            <span className="ml-auto font-mono text-caption text-ink-3">
              {filtered.length} / {tasksQuery.data.length} tasks
            </span>
          )}
        </div>
        {/* Indeterminate progress hairline while a move is in flight (§6.4). */}
        {move.isPending && (
          <span aria-hidden="true" className="skeleton absolute inset-x-0 bottom-0 h-0.5" />
        )}
      </div>

      {showHint && (
        <p className="mb-4 text-micro text-ink-3">
          Drag with the mouse, or focus a card and press Space, then arrow keys.
        </p>
      )}

      {tasksQuery.isError && (
        <ErrorState
          title="Tasks could not be loaded"
          onRetry={() => void tasksQuery.refetch()}
          retrying={tasksQuery.isFetching}
        />
      )}

      {tasksQuery.data && tasksQuery.data.length === 0 && !filtersActive && (
        <EmptyState
          title="The board is empty"
          description="Create the first task to get moving."
          action={
            canDrag ? (
              <button
                type="button"
                onClick={() => setAddIn("todo")}
                className="btn btn-primary"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                New task
              </button>
            ) : undefined
          }
        />
      )}

      <DragDropContext onDragEnd={onDragEnd}>
        {/* Horizontal snap-scroll board: fixed 288px columns on desktop, 85vw
            on mobile so the next column peeks (§6.1/§6.5). Edge fades signal
            that more columns exist off-screen — without them a clipped 5th
            column at ~1440px looks like a rendering bug, not a scroll hint. */}
        <div className="relative">
        <div
          ref={boardScrollRef}
          onScroll={updateScrollEdges}
          className="flex snap-x snap-proximity items-start gap-3 overflow-x-auto pb-2"
        >
          {KANBAN_COLUMNS.map((status) => (
            <Droppable key={status} droppableId={status}>
              {(provided, snapshot) => {
                // Huge-board render cap (IMPROVEMENT_PLAN 4.8): at most
                // COLUMN_RENDER_CAP cards per column until the user expands
                // it. The cap slices a PREFIX of the position-sorted column,
                // so Draggable indices still line up with the full column and
                // onDragEnd's id-based drop resolution is unaffected for the
                // visible cards.
                const columnTasks = columns[status];
                const expanded = expandedColumns[status] === true;
                const capped = columnTasks.length > COLUMN_RENDER_CAP;
                const visibleTasks =
                  capped && !expanded
                    ? columnTasks.slice(0, COLUMN_RENDER_CAP)
                    : columnTasks;

                return (
                  <section
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    // audit-8 a11y P2-7: name each column region so SR users
                    // can jump between them instead of hearing five anonymous
                    // containers of cards.
                    aria-labelledby={`board-col-title-${status}`}
                    className={cn(
                      "flex w-[85vw] shrink-0 snap-start flex-col rounded-md border border-line bg-surface-2 lg:w-72",
                      snapshot.isDraggingOver && "border-accent bg-accent-soft/50",
                    )}
                  >
                    <header className="flex h-10 shrink-0 items-center justify-between gap-2 px-3">
                      <span
                        id={`board-col-title-${status}`}
                        className="flex items-center gap-2 text-ui font-semibold text-ink-1"
                      >
                        <span className={cn("h-2 w-2 rounded-full", STATUS_DOT[status])} />
                        {COLUMN_TITLES[status]}
                      </span>
                      <CountChip className="bg-surface">
                        {tasksQuery.isLoading ? "·" : columnTasks.length}
                      </CountChip>
                    </header>

                    <div className="flex max-h-[calc(100vh-220px)] flex-col gap-2 overflow-y-auto p-2">
                      {tasksQuery.isLoading &&
                        Array.from({ length: 2 }).map((_, i) => (
                          <div key={i} className="skeleton h-20 w-full" />
                        ))}
                      {!tasksQuery.isLoading &&
                        columnTasks.length === 0 &&
                        !snapshot.isDraggingOver && (
                          <div className="rounded-md border border-dashed border-line-strong px-3 py-6 text-center text-caption text-ink-3">
                            {filtersActive ? "No matches" : "No tasks"}
                          </div>
                        )}
                      {visibleTasks.map((task, index) => (
                        <Draggable
                          key={task.id}
                          draggableId={String(task.id)}
                          index={index}
                          isDragDisabled={!canDrag}
                        >
                          {(dragProvided, dragSnapshot) => {
                            // audit-8 a11y P2-8: split the library's drag
                            // handle in two. The sensors resolve drags via
                            // closest('[data-rfd-drag-handle-*]'), so the
                            // WRAPPER keeps only the data attributes +
                            // HTML5-drag guard — whole-card pointer dragging
                            // is preserved — while the semantic/focus parts
                            // (role="button", tabIndex, aria-describedby)
                            // move to a dedicated grip SIBLING of TaskCard.
                            // Previously the role="button" wrapper contained
                            // the card's focusable Link/Menu, which is invalid
                            // ARIA; the split also keeps TaskCard's memo
                            // contract (no fresh handle object passed in).
                            const handle = dragProvided.dragHandleProps;
                            const wrapperHandleAttrs = handle
                              ? {
                                  "data-rfd-drag-handle-draggable-id":
                                    handle["data-rfd-drag-handle-draggable-id"],
                                  "data-rfd-drag-handle-context-id":
                                    handle["data-rfd-drag-handle-context-id"],
                                  draggable: handle.draggable,
                                  onDragStart: handle.onDragStart,
                                }
                              : undefined;
                            return (
                            <div
                              ref={dragProvided.innerRef}
                              {...dragProvided.draggableProps}
                              {...wrapperHandleAttrs}
                              className={cn(
                                "group/drag relative rounded-md",
                                canDrag && "cursor-grab active:cursor-grabbing",
                                dragSnapshot.isDragging && "shadow-e3 opacity-95",
                              )}
                            >
                              {canDrag && handle && (
                                <button
                                  type="button"
                                  {...handle}
                                  data-testid="drag-handle"
                                  aria-label={`Drag ${task.title}`}
                                  className="absolute left-0.5 top-1/2 z-10 -translate-y-1/2 cursor-grab rounded p-1 text-ink-3 opacity-0 transition-opacity focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:cursor-grabbing group-hover/drag:opacity-100"
                                >
                                  <GripVertical className="h-4 w-4" aria-hidden="true" />
                                </button>
                              )}
                              <TaskCard
                                task={task}
                                href={`/projects/${project.id}/tasks/${task.id}`}
                                draggable={canDrag}
                                canDuplicate={canDrag}
                                onDuplicate={handleDuplicate}
                              />
                            </div>
                            );
                          }}
                        </Draggable>
                      ))}
                      {/* Drop slot indicator: the placeholder element keeps its
                          library-driven height; .drop-slot draws the accent line. */}
                      {provided.placeholder != null &&
                        cloneElement(
                          provided.placeholder as ReactElement<{ className?: string }>,
                          { className: "drop-slot" },
                        )}
                      {capped && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedColumns((current) => ({
                              ...current,
                              [status]: !expanded,
                            }))
                          }
                          aria-expanded={expanded}
                          className="btn btn-ghost h-8 shrink-0 justify-center text-caption text-ink-3 hover:text-ink-2"
                        >
                          {expanded ? "Show less" : `Show all (${columnTasks.length})`}
                        </button>
                      )}
                    </div>

                    {canDrag && (
                      <div className="shrink-0 p-2 pt-0">
                        <button
                          type="button"
                          onClick={() => setAddIn(status)}
                          className="btn btn-ghost h-8 justify-start text-ink-3 hover:text-ink-2"
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                          Add task
                        </button>
                      </div>
                    )}
                  </section>
                );
              }}
            </Droppable>
          ))}
        </div>
        {scrollEdges.right && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-linear-to-l from-canvas to-transparent"
          />
        )}
        {scrollEdges.left && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-12 bg-linear-to-r from-canvas to-transparent"
          />
        )}
        </div>
      </DragDropContext>

      {addIn !== null && (
        <TaskFormModal
          projectId={project.id}
          members={project.members}
          open
          onClose={() => setAddIn(null)}
          defaultStatus={addIn}
        />
      )}

      {move.isPending && (
        <p className="sr-only" role="status" aria-live="polite">
          Saving move…
        </p>
      )}
    </>
  );
}