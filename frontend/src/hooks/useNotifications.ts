import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { toast } from "@/stores/toast";
import { pluralize } from "@/utils/labels";
import type { NotificationListFilters } from "@/types/api";

export function useNotifications(filters: NotificationListFilters = {}) {
  return useQuery({
    queryKey: queryKeys.notifications(filters),
    queryFn: () => api.notifications.list(filters),
  });
}

/** Live badge count: `unread_count` from the notifications envelope. */
export function useUnreadNotificationCount() {
  return useQuery({
    queryKey: queryKeys.unreadCount,
    queryFn: async () => {
      const data = await api.notifications.list({ unread_only: true, page_size: 1 });
      return data.unread_count;
    },
    staleTime: 15_000,
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.notifications.markRead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.unreadCount });
    },
    onError: (error: ApiError) => toast.error("Could not mark as read", error.message),
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.notifications.markAllRead(),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.unreadCount });
      toast.success(`${pluralize(data.updated, "notification")} marked as read`);
    },
    onError: (error: ApiError) => toast.error("Could not mark all as read", error.message),
  });
}

export function useDeleteNotification() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.notifications.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.unreadCount });
    },
    onError: (error: ApiError) => toast.error("Could not delete notification", error.message),
  });
}
