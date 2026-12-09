/** Client-side mirror of the contract's RBAC matrix (backend is authoritative). */
import type { Project, Role, Team } from "@/types/api";

export const ROLE_RANK: Record<Role, number> = {
  owner: 4,
  admin: 3,
  member: 2,
  viewer: 1,
};

export function atLeast(role: Role | null, minimum: Role): boolean {
  if (!role) return false;
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

/**
 * Effective project role: project owner -> `owner`, else explicit project
 * member role, else `null` (team-derived roles are only surfaced by the API in
 * `project.members`, so they are covered by the member lookup).
 */
export function effectiveProjectRole(
  project: Project | undefined,
  userId: number | null | undefined,
): Role | null {
  if (!project || userId === null || userId === undefined) return null;
  if (project.owner_id === userId) return "owner";
  const membership = project.members.find((m) => m.user_id === userId);
  return membership ? membership.role : null;
}

export function effectiveTeamRole(
  team: Team | undefined,
  userId: number | null | undefined,
): Role | null {
  if (!team || userId === null || userId === undefined) return null;
  if (team.owner_id === userId) return "owner";
  const membership = team.members.find((m) => m.user_id === userId);
  return membership ? membership.role : null;
}

export const canViewProject = (role: Role | null) => atLeast(role, "viewer");
export const canEditTasks = (role: Role | null) => atLeast(role, "member");
export const canComment = (role: Role | null) => atLeast(role, "member");
export const canUpload = (role: Role | null) => atLeast(role, "member");
export const canEditProject = (role: Role | null) => atLeast(role, "admin");
export const canManageMembers = (role: Role | null) => atLeast(role, "admin");
/** Delete other people's comments/attachments (backend: author OR project admin+). */
export const canManageContent = (role: Role | null) => atLeast(role, "admin");
export const canDeleteProject = (role: Role | null) => role === "owner";
export const canDeleteTeam = (role: Role | null) => role === "owner";
export const canEditTeam = (role: Role | null) => atLeast(role, "admin");

/** Owner role can never be changed/left. */
export const isOwnerRow = (role: Role) => role === "owner";
