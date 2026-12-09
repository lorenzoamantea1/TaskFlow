"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  DragDropContext,
  Draggable,
  Droppable,
  type DropResult,
} from "@hello-pangea/dnd";
import { ArrowLeft, Filter, Plus } from "lucide-react";
import { PageHeader } from "@/components/shell/Blocks";
import { TaskCard } from "@/components/tasks/TaskCard";
import { TaskFormModal } from "@/components/tasks/TaskFormModal";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Input, Select } from "@/components/ui/Field";
import { useProject, useProjectTags } from "@/hooks/useProjects";
import { useMoveTask, useProjectTasks } from "@/hooks/useTasks";
import { useAuthStore } from "@/stores/auth";
import { ApiError } from "@/services/api";
import { effectiveProjectRole, canEditTasks } from "@/utils/rbac";
import {
  COLUMN_TITLES,
  KANBAN_COLUMNS,
  filterBoardTasks,
  groupTasksByStatus,
} from "@/utils/kanban";
import { PRIORITIES, type Priority, type TaskStatus } from "@/types/api";
import { PRIORITY_LABELS, STATUS_DOT } from "@/utils/labels";
import { cn } from "@/utils/cn";

export function BoardView() {
  const params = useParams<{ id: string }>();
  const projectId = Number(params.id);
  const safeProjectId = Number.isFinite(projectId) ? projectId : null;
  const user = useAuthStore((state) => state.user);

  const projectQuery = useProject(safeProjectId);
  const tasksQuery = useProjectTasks(safeProjectId);
  const tagsQuery = useProjectTags(safeProjectId);
  const move = useMoveTask();

  const project = projectQuery.data;
  const role = effectiveProjectRole(project, user?.id);
  const canDrag = canEditTasks(role);

  const [q, setQ] = useState("");
  const [priority, setPriority] = useState<"" | Priority>("");
  const [assigneeId, setAssigneeId] = useState<"all" | "none" | number>("all");
  const [tag, setTag] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [addIn, setAddIn] = useState<TaskStatus | null>(null);

  const filtered = useMemo(
    () =>
      filterBoardTasks(tasksQuery.data ?? [], {
        q: q || undefined,
        priority: priority ? [priority] : undefined,
        assigneeId,
        tag: tag || undefined,
        showOverdueOnly: overdueOnly,
      }),
    [tasksQuery.data, q, priority, assigneeId, tag, overdueOnly],
  );
  const columns = useMemo(() => groupTasksByStatus(filtered), [filtered]);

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
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="skeleton h-64 w-full" />
        ))}
      </div>
    );
  }

  if (projectQuery.isError || !project) {
    return (
      <ErrorState
        title="Board unavailable"
        message={
          projectQuery.error instanceof ApiError
            ? projectQuery.error.status === 404 || projectQuery.error.status === 403
              ? "This project does not exist or you do not have access."
              : projectQuery.error.message
            : undefined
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
            <Link href="/projects" className="hover:text-indigo-600">
              Projects
            </Link>
            <span className="mx-1">/</span>
            <Link href={`/projects/${project.id}`} className="hover:text-indigo-600">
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

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-slate-400">
          <Filter className="h-3.5 w-3.5" aria-hidden="true" />
          Filters
        </span>
        <Input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Search tasks…"
          aria-label="Search tasks"
          className="max-w-52"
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
        <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(event) => setOverdueOnly(event.target.checked)}
          />
          Overdue only
        </label>
        {filtersActive && (
          <button
            type="button"
            className="btn btn-ghost text-sm"
            onClick={() => {
              setQ("");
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
          <span className="ml-auto text-xs text-slate-400">
            {filtered.length} / {tasksQuery.data.length} tasks
          </span>
        )}
      </div>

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
        <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {KANBAN_COLUMNS.map((status) => (
            <Droppable key={status} droppableId={status}>
              {(provided, snapshot) => (
                <div
                  ref={provided.innerRef}
                  {...provided.droppableProps}
                  className={cn(
                    "card flex min-h-40 flex-col p-3",
                    snapshot.isDraggingOver &&
                      "border-indigo-300 bg-indigo-50 dark:border-indigo-800 dark:bg-indigo-950/40",
                  )}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
                      <span className={cn("h-2 w-2 rounded-full", STATUS_DOT[status])} />
                      {COLUMN_TITLES[status]}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      {tasksQuery.isLoading ? "·" : columns[status].length}
                    </span>
                  </div>

                  <div className="flex flex-col gap-2">
                    {tasksQuery.isLoading &&
                      Array.from({ length: 2 }).map((_, i) => (
                        <div key={i} className="skeleton h-20 w-full" />
                      ))}
                    {!tasksQuery.isLoading &&
                      columns[status].length === 0 &&
                      !snapshot.isDraggingOver && (
                        <div className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-400 dark:border-slate-800 dark:text-slate-500">
                          {filtersActive ? "No matches" : "No tasks"}
                        </div>
                      )}
                    {columns[status].map((task, index) => (
                      <Draggable
                        key={task.id}
                        draggableId={String(task.id)}
                        index={index}
                        isDragDisabled={!canDrag}
                      >
                        {(dragProvided, dragSnapshot) => (
                          <div
                            ref={dragProvided.innerRef}
                            {...dragProvided.draggableProps}
                            {...dragProvided.dragHandleProps}
                            className={cn(
                              canDrag && "cursor-grab active:cursor-grabbing",
                              dragSnapshot.isDragging &&
                                "rounded-lg opacity-90 shadow-xl shadow-slate-900/10 dark:shadow-black/40",
                            )}
                          >
                            <TaskCard
                              task={task}
                              href={`/projects/${project.id}/tasks/${task.id}`}
                              compact
                            />
                          </div>
                        )}
                      </Draggable>
                    ))}
                    {provided.placeholder}
                  </div>

                  {canDrag && (
                    <button
                      type="button"
                      onClick={() => setAddIn(status)}
                      className="btn btn-ghost mt-2 justify-start text-slate-500"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Add task
                    </button>
                  )}
                </div>
              )}
            </Droppable>
          ))}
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
