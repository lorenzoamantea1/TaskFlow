import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { toast } from "@/stores/toast";
import type { Subtask } from "@/types/api";

/**
 * Per-task checklist items (Batch 6 §1). Cache shape is `Subtask[]` ordered by
 * `position` ascending (the server's list order); every mutation patches the
 * cache in place and only falls back to invalidation when the shape is unknown.
 */
export function useSubtasks(taskId: number | null) {
  return useQuery<Subtask[]>({
    queryKey: queryKeys.subtasks(taskId ?? 0),
    queryFn: async () => {
      const data = await api.tasks.subtasks.list(taskId as number);
      return data.items;
    },
    enabled: taskId !== null,
  });
}

export function useCreateSubtask(taskId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (title: string) =>
      api.tasks.subtasks.create(taskId, { title }),
    onSuccess: (subtask) => {
      queryClient.setQueryData<Subtask[]>(queryKeys.subtasks(taskId), (current) => {
        if (!current) return [subtask];
        return current.some((item) => item.id === subtask.id)
          ? current
          : [...current, subtask];
      });
    },
    onError: (error: ApiError) =>
      toast.error("Could not add subtask", error.message),
  });
}

export interface UpdateSubtaskVariables {
  subtaskId: number;
  title?: string;
  done?: boolean;
}

export function useUpdateSubtask(taskId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateSubtaskVariables) =>
      api.tasks.subtasks.update(taskId, input.subtaskId, {
        title: input.title,
        done: input.done,
      }),
    onSuccess: (subtask) => {
      queryClient.setQueryData<Subtask[]>(queryKeys.subtasks(taskId), (current) =>
        current
          ? current.map((item) => (item.id === subtask.id ? subtask : item))
          : current,
      );
    },
    onError: (error: ApiError) =>
      toast.error("Could not update subtask", error.message),
  });
}

export function useDeleteSubtask(taskId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (subtaskId: number) => api.tasks.subtasks.remove(taskId, subtaskId),
    onSuccess: (_data, subtaskId) => {
      queryClient.setQueryData<Subtask[]>(queryKeys.subtasks(taskId), (current) =>
        current ? current.filter((item) => item.id !== subtaskId) : current,
      );
    },
    onError: (error: ApiError) =>
      toast.error("Could not delete subtask", error.message),
  });
}