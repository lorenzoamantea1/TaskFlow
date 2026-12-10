import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/services/api";
import { queryKeys } from "@/services/queryKeys";
import { toast } from "@/stores/toast";
import type { Role, TeamCreateInput, TeamUpdateInput } from "@/types/api";

export function useTeams(params: { page?: number; page_size?: number } = {}) {
  return useQuery({
    queryKey: queryKeys.teams(params),
    queryFn: () => api.teams.list(params),
  });
}

export function useTeam(teamId: number | null) {
  return useQuery({
    queryKey: queryKeys.team(teamId ?? 0),
    queryFn: () => api.teams.get(teamId as number),
    enabled: teamId !== null,
  });
}

export function useCreateTeam() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: TeamCreateInput) => api.teams.create(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.teamsAll });
      toast.success("Team created");
    },
    onError: (error: ApiError) => toast.error("Could not create team", error.message),
  });
}

export function useUpdateTeam(teamId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: TeamUpdateInput) => api.teams.update(teamId, input),
    onSuccess: (team) => {
      queryClient.setQueryData(queryKeys.team(teamId), team);
      queryClient.invalidateQueries({ queryKey: queryKeys.teamsAll });
      toast.success("Team updated");
    },
    onError: (error: ApiError) => toast.error("Could not update team", error.message),
  });
}

export function useDeleteTeam() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (teamId: number) => api.teams.remove(teamId),
    onSuccess: (_data, teamId) => {
      queryClient.removeQueries({ queryKey: queryKeys.team(teamId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.teamsAll });
      toast.success("Team deleted");
    },
    onError: (error: ApiError) => toast.error("Could not delete team", error.message),
  });
}

export function useTeamMemberMutations(teamId: number) {
  const queryClient = useQueryClient();

  const invite = useMutation({
    mutationFn: (input: { email: string; role: Role }) =>
      api.teams.addMember(teamId, input),
    onSuccess: (team, input) => {
      queryClient.setQueryData(queryKeys.team(teamId), team);
      queryClient.invalidateQueries({ queryKey: queryKeys.teamsAll });
      toast.success("Invitation sent", `${input.email} was invited as ${input.role}.`);
    },
    onError: (error: ApiError) => toast.error("Invitation failed", error.message),
  });

  const changeRole = useMutation({
    mutationFn: (input: { userId: number; role: Role }) =>
      api.teams.updateMemberRole(teamId, input.userId, input.role),
    onSuccess: (team) => {
      queryClient.setQueryData(queryKeys.team(teamId), team);
      toast.success("Role updated");
    },
    onError: (error: ApiError) => toast.error("Could not change role", error.message),
  });

  const removeMember = useMutation({
    mutationFn: (userId: number) => api.teams.removeMember(teamId, userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.team(teamId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.teamsAll });
      toast.success("Member removed");
    },
    onError: (error: ApiError) => toast.error("Could not remove member", error.message),
  });

  return { invite, changeRole, removeMember };
}
