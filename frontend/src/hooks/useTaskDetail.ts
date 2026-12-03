import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { toast } from "@/stores/toast";
import { validateAttachment } from "@/utils/files";
import type { Attachment, Comment } from "@/types/api";

export function useComments(taskId: number | null) {
  return useQuery<Comment[]>({
    queryKey: queryKeys.comments(taskId ?? 0),
    queryFn: async () => {
      const data = await api.comments.list(taskId as number, { page_size: 100 });
      return data.items;
    },
    enabled: taskId !== null,
  });
}

export function useAddComment(taskId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (content: string) => api.comments.create(taskId, content),
    onSuccess: (comment) => {
      queryClient.setQueryData<Comment[]>(queryKeys.comments(taskId), (current) => {
        if (!current) return [comment];
        return current.some((item) => item.id === comment.id)
          ? current
          : [...current, comment];
      });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (error: ApiError) => toast.error("Could not post comment", error.message),
  });
}

export function useDeleteComment(taskId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (commentId: number) => api.comments.remove(commentId),
    onSuccess: (_data, commentId) => {
      queryClient.setQueryData<Comment[]>(queryKeys.comments(taskId), (current) =>
        current ? current.filter((comment) => comment.id !== commentId) : current,
      );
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
