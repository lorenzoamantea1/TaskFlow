"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { useToastStore } from "@/stores/toast";
import type { AdminUserFilters } from "@/types/api";

export function useAdminOverview() {
  return useQuery({ queryKey: queryKeys.adminOverview, queryFn: api.admin.overview });
}

export function useAdminUsers(filters: AdminUserFilters) {
  return useQuery({
    queryKey: queryKeys.adminUsers(filters),
    queryFn: () => api.admin.users(filters),
  });
}

/**
 * The two row controls. Every success/failure speaks through the toast
 * store, and any mutation invalidates the whole admin prefix so the
 * directory, the counters and the attention block stay in one truth.
 */
export function useAdminMutations() {
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);

  const setAdmin = useMutation({
    mutationFn: (vars: { id: number; is_admin: boolean }) =>
      api.admin.setAdmin(vars.id, vars.is_admin),
    onSuccess: (user) => {
      push({
        title: user.is_admin
          ? `${user.username} is an admin now`
          : `${user.username} is no longer an admin`,
        variant: "success",
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminAll });
    },
    onError: (error) =>
      push({
        title: "Could not change the admin flag",
        description: error instanceof ApiError ? error.message : undefined,
        variant: "error",
      }),
  });

  const unlock = useMutation({
    mutationFn: (id: number) => api.admin.unlock(id),
    onSuccess: (user) => {
      push({ title: `Login lock released for ${user.username}`, variant: "success" });
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminAll });
    },
    onError: (error) =>
      push({
        title: "Could not release the lock",
        description: error instanceof ApiError ? error.message : undefined,
        variant: "error",
      }),
  });

  return { setAdmin, unlock };
}