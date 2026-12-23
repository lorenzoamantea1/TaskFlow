"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { useToastStore } from "@/stores/toast";
import type { AdminUser, AdminUserFilters, Paginated } from "@/types/api";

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

  // Write the mutated row straight into every cached directory page before
  // invalidating: the refetch that follows can land out of order (an older
  // snapshot resolving late), and until it does the row must not flicker
  // back to its previous state.
  const patchCachedRow = (user: AdminUser) => {
    queryClient.setQueriesData<Paginated<AdminUser>>(
      { queryKey: queryKeys.adminAll },
      (old) =>
        old && Array.isArray(old.items)
          ? { ...old, items: old.items.map((row) => (row.id === user.id ? user : row)) }
          : old,
    );
  };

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
      patchCachedRow(user);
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
      patchCachedRow(user);
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminAll });
    },
    onError: (error) =>
      push({
        title: "Could not release the lock",
        description: error instanceof ApiError ? error.message : undefined,
        variant: "error",
      }),
  });

  // The account utilities: close/reopen (reversible), delete (not),
  // force password reset (kicks sessions) and the verification re-mail.
  const close = useMutation({
    mutationFn: (id: number) => api.admin.close(id),
    onSuccess: (user) => {
      push({ title: `${user.username}'s account is closed`, variant: "success" });
      patchCachedRow(user);
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminAll });
    },
    onError: (error) =>
      push({
        title: "Could not close the account",
        description: error instanceof ApiError ? error.message : undefined,
        variant: "error",
      }),
  });

  const reopen = useMutation({
    mutationFn: (id: number) => api.admin.reopen(id),
    onSuccess: (user) => {
      push({ title: `${user.username}'s account is open again`, variant: "success" });
      patchCachedRow(user);
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminAll });
    },
    onError: (error) =>
      push({
        title: "Could not reopen the account",
        description: error instanceof ApiError ? error.message : undefined,
        variant: "error",
      }),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.admin.remove(id),
    onSuccess: () => {
      push({ title: "Account deleted", variant: "success" });
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminAll });
    },
    onError: (error) =>
      push({
        title: "Could not delete the account",
        description: error instanceof ApiError ? error.message : undefined,
        variant: "error",
      }),
  });

  const forceReset = useMutation({
    mutationFn: (id: number) => api.admin.forceReset(id),
    onSuccess: () => {
      push({
        title: "Reset link sent — sessions revoked",
        variant: "success",
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminAll });
    },
    onError: (error) =>
      push({
        title: "Could not send the reset link",
        description: error instanceof ApiError ? error.message : undefined,
        variant: "error",
      }),
  });

  const resend = useMutation({
    mutationFn: (id: number) => api.admin.resend(id),
    onSuccess: () => {
      push({ title: "Verification email sent", variant: "success" });
    },
    onError: (error) =>
      push({
        title: "Could not send the verification email",
        description: error instanceof ApiError ? error.message : undefined,
        variant: "error",
      }),
  });

  return { setAdmin, unlock, close, reopen, remove, forceReset, resend };
}