import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { toast } from "@/stores/toast";
import { COLUMN_TITLES, planTaskMoveByIds, type MoveTarget } from "@/utils/kanban";
import type { Task, TaskCreateInput, TaskListFilters, TaskUpdateInput } from "@/types/api";

/** All tasks of a project (board cache shape: `Task[]`). */
export function useProjectTasks(projectId: number | null) {
  return useQuery<Task[]>({
    queryKey: queryKeys.projectTasks(projectId ?? 0),
    queryFn: async () => {
      const data = await api.projects.tasks(projectId as number);
      return data.items;
    },
    enabled: projectId !== null,
  });
}

export function useTasks(filters: TaskListFilters = {}) {
  return useQuery({
    queryKey: queryKeys.tasks(filters),
    queryFn: () => api.tasks.list(filters),
  });
}

export function useTask(taskId: number | null) {
  return useQuery({
    queryKey: queryKeys.task(taskId ?? 0),
    queryFn: () => api.tasks.get(taskId as number),
    enabled: taskId !== null,
  });
}

function patchTaskCaches(
  queryClient: ReturnType<typeof useQueryClient>,
  task: Task,
) {
  queryClient.setQueryData(queryKeys.task(task.id), task);
  queryClient.setQueryData<Task[]>(queryKeys.projectTasks(task.project_id), (current) => {
    if (!current) return current;
    return current.some((item) => item.id === task.id)
      ? current.map((item) => (item.id === task.id ? task : item))
      : [...current, task];
  });
}

// projectId kept for call-site symmetry; cache invalidation is project-wide.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function useCreateTask(projectId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: TaskCreateInput) => api.tasks.create(input),
    onSuccess: (task) => {
      patchTaskCaches(queryClient, task);
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.analyticsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasksListAll });
      toast.success("Task created", task.title);
    },
    onError: (error: ApiError) => toast.error("Could not create task", error.message),
  });
}

export function useUpdateTask(taskId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: TaskUpdateInput) => api.tasks.update(taskId, input),
    onSuccess: (task) => {
      patchTaskCaches(queryClient, task);
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.analyticsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasksListAll });
    },
    onError: (error: ApiError) => toast.error("Could not save task", error.message),
  });
}

export function useDeleteTask(projectId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (taskId: number) => api.tasks.remove(taskId),
    onSuccess: (_data, taskId) => {
      queryClient.setQueryData<Task[]>(queryKeys.projectTasks(projectId), (current) =>
        current ? current.filter((task) => task.id !== taskId) : current,
      );
      queryClient.removeQueries({ queryKey: queryKeys.task(taskId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.analyticsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasksListAll });
      toast.success("Task deleted");
    },
    onError: (error: ApiError) => toast.error("Could not delete task", error.message),
  });
}

/**
 * Batch 6 §4: copy a task (title + " (copy)", same column tail — the server
 * decides the copy). Success toasts + refreshes board/list caches; the caller
 * navigates via the mutation's own onSuccess callback.
 */
export function useDuplicateTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (taskId: number) => api.tasks.duplicate(taskId),
    onSuccess: (task) => {
      patchTaskCaches(queryClient, task);
      queryClient.invalidateQueries({
        queryKey: queryKeys.projectTasks(task.project_id),
        exact: true,
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasksListAll });
      toast.success("Task duplicated", task.title);
    },
    onError: (error: ApiError) =>
      toast.error("Could not duplicate task", error.message),
  });
}

export interface MoveTaskVariables {
  projectId: number;
  /** Id-based drop description — safe under board filters (see kanban.ts). */
  target: MoveTarget;
}

/**
 * Optimistic kanban move: local cache updated immediately, `PATCH
 * /api/tasks/{id}/move` persisted, cache reverted + toast on failure.
 */
export function useMoveTask() {
  const queryClient = useQueryClient();

  return useMutation<Task, ApiError, MoveTaskVariables, { snapshot: Task[] }>({
    mutationKey: ["move-task"],
    mutationFn: async (variables) => {
      // The cache is still pristine here (onMutate only snapshots + cancels):
      // planning AFTER an optimistic rewrite would resolve source.index against
      // already-moved tasks and PATCH the wrong task id.
      const current =
        queryClient.getQueryData<Task[]>(queryKeys.projectTasks(variables.projectId)) ?? [];
      const plan = planTaskMoveByIds(current, variables.target);
      if (!plan) throw new ApiError(0, "Nothing to move");
      queryClient.setQueryData<Task[]>(queryKeys.projectTasks(variables.projectId), plan.tasks);
      return api.tasks.move(plan.taskId, {
        status: plan.status,
        position: plan.position,
      });
    },
    onMutate: async (variables) => {
      const key = queryKeys.projectTasks(variables.projectId);
      await queryClient.cancelQueries({ queryKey: key });
      const snapshot = queryClient.getQueryData<Task[]>(key) ?? [];
      return { snapshot };
    },
    onError: (error, variables, context) => {
      if (context?.snapshot) {
        queryClient.setQueryData<Task[]>(
          queryKeys.projectTasks(variables.projectId),
          context.snapshot,
        );
      }
      toast.error("Move failed — board restored", error.message);
    },
    onSuccess: (task, _variables, context) => {
      patchTaskCaches(queryClient, task);
      // Batch 6 §5: successful moves offer an Undo that re-sends the task's
      // PRE-move status/position. The server recomputes positions, so an exact
      // revert is best-effort — the board refetch reconciles afterwards. No
      // toast on the error path: onError above already toasts.
      const previous = context?.snapshot?.find((item) => item.id === task.id);
      if (
        previous &&
        (previous.status !== task.status || previous.position !== task.position)
      ) {
        const revertTo = { status: previous.status, position: previous.position };
        toast.success(`Moved to ${COLUMN_TITLES[task.status]}`, undefined, {
          label: "Undo",
          onClick: () => {
            void api.tasks
              .move(task.id, revertTo)
              .then(() => {
                void queryClient.invalidateQueries({
                  queryKey: queryKeys.projectTasks(task.project_id),
                  exact: true,
                });
                void queryClient.invalidateQueries({
                  queryKey: queryKeys.projectsAll,
                });
                void queryClient.invalidateQueries({
                  queryKey: queryKeys.tasksListAll,
                });
              })
              .catch((error: ApiError) =>
                toast.error("Undo failed", error.message),
              );
          },
        });
      }
    },
    onSettled: (_task, _error, variables) => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.projectTasks(variables.projectId),
        exact: true,
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.projectsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.tasksListAll });
    },
  });
}
