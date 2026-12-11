import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { toast } from "@/stores/toast";
import { validateAttachment } from "@/utils/files";
import type { Attachment, Comment, Task } from "@/types/api";

/** Contract maximum for the comments endpoint (API_CONTRACT.md §comments). */
const COMMENT_PAGE_SIZE = 100;

/** Comments cache shape: the rendered (last) page + the server's authoritative
 *  total, so the section header count never disagrees with the board chip
 *  (audit-6 F3: a >100-comment task used to show "100 comment(s)"). */
export type CommentsPage = { items: Comment[]; total: number };

export function useComments(taskId: number | null) {
  return useQuery<CommentsPage>({
    queryKey: queryKeys.comments(taskId ?? 0),
    queryFn: async () => {
      // Comments are ordered oldest→newest and paginated, so page 1 holds the
      // OLDEST comments: a task with more comments than one page used to show
      // the first 100 forever and never the recent ones. Fetch the LAST page
      // (computed from the envelope `total`) and keep the server's ascending
      // order, so the newest comments are visible with the composer pinned at
      // the bottom (IMPROVEMENT_PLAN 4.8). Tasks with ≤ 100 comments (0
      // included) are fully covered by the first fetch — no second request.
      const first = await api.comments.list(taskId as number, {
        page: 1,
        page_size: COMMENT_PAGE_SIZE,
      });
      const pageSize = first.page_size > 0 ? first.page_size : COMMENT_PAGE_SIZE;
      if (first.total <= pageSize) {
        return { items: first.items, total: first.total };
      }
      const last = await api.comments.list(taskId as number, {
        page: Math.ceil(first.total / pageSize),
        page_size: pageSize,
      });
      return { items: last.items, total: first.total };
    },
    enabled: taskId !== null,
  });
}

export function useAddComment(taskId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (content: string) => api.comments.create(taskId, content),
    onSuccess: (comment) => {
      queryClient.setQueryData<CommentsPage>(queryKeys.comments(taskId), (current) => {
        if (!current) return { items: [comment], total: 1 };
        return current.items.some((item) => item.id === comment.id)
          ? current
          : { items: [...current.items, comment], total: current.total + 1 };
      });
      // Only invalidate what a new comment actually affects (audit-3 F11):
      // the board of THIS project (comment_count chips) and the global list
      // keys. The old raw ["tasks"] literal invalidated every cached board in
      // the app — every project ever visited — just to refresh one counter.
      const task = queryClient.getQueryData<Task>(queryKeys.task(taskId));
      if (task) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.projectTasks(task.project_id),
        });
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.tasksListAll });
    },
    onError: (error: ApiError) => toast.error("Could not post comment", error.message),
  });
}

export function useUpdateComment(taskId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: { id: number; content: string }) =>
      api.comments.update(variables.id, variables.content),
    onSuccess: (comment) => {
      // The server response IS the new state — patching it in place is
      // authoritative; an immediate exact invalidation would be a guaranteed
      // double-fetch (audit-4 F-P3-9).
      queryClient.setQueryData<CommentsPage>(queryKeys.comments(taskId), (current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) =>
                item.id === comment.id ? comment : item,
              ),
            }
          : current,
      );
    },
    onError: (error: ApiError) =>
      toast.error("Could not save comment", error.message),
  });
}

export function useDeleteComment(taskId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (commentId: number) => api.comments.remove(commentId),
    onSuccess: (_data, commentId) => {
      queryClient.setQueryData<CommentsPage>(queryKeys.comments(taskId), (current) =>
        current
          ? {
              items: current.items.filter((comment) => comment.id !== commentId),
              total: Math.max(0, current.total - 1),
            }
          : current,
      );
      // The board chip reads comment_count from the project task list (and
      // WS covers comment.new only) — invalidate it from the cached task's
      // project so the chip does not sit stale (audit-4 F-P3-9).
      const task = queryClient.getQueryData<Task>(queryKeys.task(taskId));
      if (task) {
        queryClient.invalidateQueries({
          queryKey: queryKeys.projectTasks(task.project_id),
        });
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.tasksListAll });
      toast.success("Comment deleted");
    },
    onError: (error: ApiError) => toast.error("Could not delete comment", error.message),
  });
}

export function useAttachments(taskId: number | null) {
  return useQuery<Attachment[]>({
    queryKey: queryKeys.attachments(taskId ?? 0),
    queryFn: async () => {
      const data = await api.attachments.list(taskId as number);
      return data.items;
    },
    enabled: taskId !== null,
  });
}

export function useUploadAttachment(taskId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const invalid = validateAttachment(file);
      if (invalid) throw new ApiError(415, invalid);
      return api.attachments.upload(taskId, file);
    },
    onSuccess: (attachment) => {
      queryClient.setQueryData<Attachment[]>(queryKeys.attachments(taskId), (current) =>
        current ? [...current, attachment] : [attachment],
      );
      queryClient.invalidateQueries({ queryKey: queryKeys.task(taskId) });
      toast.success("Attachment uploaded", attachment.filename);
    },
    onError: (error: ApiError) => toast.error("Upload rejected", error.message),
  });
}

export function useDeleteAttachment(taskId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (attachmentId: number) => api.attachments.remove(attachmentId),
    onSuccess: (_data, attachmentId) => {
      queryClient.setQueryData<Attachment[]>(queryKeys.attachments(taskId), (current) =>
        current ? current.filter((item) => item.id !== attachmentId) : current,
      );
      queryClient.invalidateQueries({ queryKey: queryKeys.task(taskId) });
      toast.success("Attachment deleted");
    },
    onError: (error: ApiError) =>
      toast.error("Could not delete attachment", error.message),
  });
}
