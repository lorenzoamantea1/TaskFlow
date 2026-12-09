/**
 * Table-driven coverage of the client-side RBAC mirror (IMPROVEMENT_PLAN 3.5).
 *
 * The expectations here are written out explicitly (not recomputed with the
 * same `atLeast`/rank helpers), so a regression in `rbac.ts` cannot silently
 * agree with itself. Every exported helper is exercised across the full
 * role × minimum matrix, including the `null` (no role) case and the
 * owner-only delete helpers.
 */
import { describe, expect, it } from "vitest";
import {
  ROLE_RANK,
  atLeast,
  canComment,
  canDeleteProject,
  canDeleteTeam,
  canEditProject,
  canEditTasks,
  canEditTeam,
  canManageContent,
  canManageMembers,
  canUpload,
  canViewProject,
  effectiveProjectRole,
  effectiveTeamRole,
  isOwnerRow,
} from "@/utils/rbac";
import type { Project, ProjectMember, Role, Team, TeamMember } from "@/types/api";

const ROLES: Role[] = ["owner", "admin", "member", "viewer"];
const MINIMA: Role[] = ["owner", "admin", "member", "viewer"];
/** Every role plus the anonymous/no-membership case. */
const ROLES_WITH_NULL: (Role | null)[] = [...ROLES, null];

const label = (role: Role | null): string => role ?? "null";

/* --------------------------------- atLeast --------------------------------- */

// Explicit expected matrix: AT_LEAST[role][minimum]. `null` never satisfies
// anything; otherwise a role satisfies a minimum iff its rank is >= the rank.
const EXPECTED_AT_LEAST: Record<string, Record<Role, boolean>> = {
  owner: { owner: true, admin: true, member: true, viewer: true },
  admin: { owner: false, admin: true, member: true, viewer: true },
  member: { owner: false, admin: false, member: true, viewer: true },
  viewer: { owner: false, admin: false, member: false, viewer: true },
  null: { owner: false, admin: false, member: false, viewer: false },
};

const AT_LEAST_CASES = ROLES_WITH_NULL.flatMap((role) =>
  MINIMA.map((minimum) => ({
    role,
    minimum,
    expected: EXPECTED_AT_LEAST[label(role)][minimum],
    title: `atLeast(${label(role)}, ${minimum})`,
  })),
);

describe("atLeast", () => {
  it("ROLE_RANK is strictly ordered owner > admin > member > viewer", () => {
    expect(ROLE_RANK.owner).toBeGreaterThan(ROLE_RANK.admin);
    expect(ROLE_RANK.admin).toBeGreaterThan(ROLE_RANK.member);
    expect(ROLE_RANK.member).toBeGreaterThan(ROLE_RANK.viewer);
  });

  it.each(AT_LEAST_CASES)("$title", ({ role, minimum, expected }) => {
    expect(atLeast(role, minimum)).toBe(expected);
  });

  it("covers the full role × minimum matrix", () => {
    expect(AT_LEAST_CASES).toHaveLength(ROLES_WITH_NULL.length * MINIMA.length);
  });
});

/* ------------------------------- can* helpers ------------------------------ */

interface CanCase {
  name: string;
  fn: (role: Role | null) => boolean;
  /** Roles for which the helper returns true; `null` is never in the set. */
  trueRoles: Set<Role>;
}

const CAN_HELPERS: CanCase[] = [
  { name: "canViewProject", fn: canViewProject, trueRoles: new Set(["owner", "admin", "member", "viewer"]) },
  { name: "canEditTasks", fn: canEditTasks, trueRoles: new Set(["owner", "admin", "member"]) },
  { name: "canComment", fn: canComment, trueRoles: new Set(["owner", "admin", "member"]) },
  { name: "canUpload", fn: canUpload, trueRoles: new Set(["owner", "admin", "member"]) },
  { name: "canEditProject", fn: canEditProject, trueRoles: new Set(["owner", "admin"]) },
  { name: "canManageMembers", fn: canManageMembers, trueRoles: new Set(["owner", "admin"]) },
  { name: "canManageContent", fn: canManageContent, trueRoles: new Set(["owner", "admin"]) },
  { name: "canEditTeam", fn: canEditTeam, trueRoles: new Set(["owner", "admin"]) },
  { name: "canDeleteProject", fn: canDeleteProject, trueRoles: new Set(["owner"]) },
  { name: "canDeleteTeam", fn: canDeleteTeam, trueRoles: new Set(["owner"]) },
];

const CAN_CASES = CAN_HELPERS.flatMap(({ name, fn, trueRoles }) =>
  ROLES_WITH_NULL.map((role) => ({
    name,
    fn,
    role,
    expected: role !== null && trueRoles.has(role),
    title: `${name}(${label(role)})`,
  })),
);

describe("can* permission helpers", () => {
  it.each(CAN_CASES)("$title", ({ fn, role, expected }) => {
    expect(fn(role)).toBe(expected);
  });

  it("denies every helper for a null role", () => {
    for (const { fn } of CAN_HELPERS) {
      expect(fn(null)).toBe(false);
    }
  });

  it("gates the owner-only delete helpers on owner exactly", () => {
    for (const role of ROLES) {
      expect(canDeleteProject(role)).toBe(role === "owner");
      expect(canDeleteTeam(role)).toBe(role === "owner");
    }
  });
});

/* -------------------------------- isOwnerRow ------------------------------- */

describe("isOwnerRow", () => {
  it.each(ROLES)("isOwnerRow(%s)", (role) => {
    expect(isOwnerRow(role)).toBe(role === "owner");
  });
});

/* --------------------------- effective*Role lookups ------------------------ */

function projectMember(user_id: number, role: Role, username = `u${user_id}`): ProjectMember {
  return { user_id, username, avatar_url: null, role };
}

function teamMember(user_id: number, role: Role, username = `u${user_id}`): TeamMember {
  return {
    user_id,
    username,
    email: `${username}@example.com`,
    avatar_url: null,
    role,
    joined_at: "2026-01-01T00:00:00Z",
  };
}

function projectFixture(overrides: Partial<Project> = {}): Project {
  return {
    id: 1,
    name: "Project",
    description: null,
    owner_id: 100,
    team_id: null,
    status: "active",
    priority: "medium",
    start_date: null,
    deadline: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    progress: 0,
    task_count: 0,
    completed_task_count: 0,
    members: [],
    ...overrides,
  };
}

function teamFixture(overrides: Partial<Team> = {}): Team {
  return {
    id: 2,
    name: "Team",
    owner_id: 200,
    created_at: "2026-01-01T00:00:00Z",
    members: [],
    ...overrides,
  };
}

interface RoleCase {
  title: string;
  expected: Role | null;
}

const PROJECT_CASES: (RoleCase & {
  project: Project | undefined;
  userId: number | null | undefined;
})[] = [
  { title: "missing project", project: undefined, userId: 100, expected: null },
  { title: "null user id", project: projectFixture(), userId: null, expected: null },
  { title: "undefined user id", project: projectFixture(), userId: undefined, expected: null },
  { title: "owner_id wins", project: projectFixture({ owner_id: 100 }), userId: 100, expected: "owner" },
  {
    title: "explicit member role",
    project: projectFixture({ members: [projectMember(5, "admin")] }),
    userId: 5,
    expected: "admin",
  },
  {
    title: "member viewer role",
    project: projectFixture({ members: [projectMember(5, "viewer")] }),
    userId: 5,
    expected: "viewer",
  },
  {
    title: "owner listed as a member still resolves to owner",
    project: projectFixture({ owner_id: 100, members: [projectMember(100, "viewer")] }),
    userId: 100,
    expected: "owner",
  },
  {
    title: "non-member, non-owner",
    project: projectFixture({ members: [projectMember(5, "admin")] }),
    userId: 999,
    expected: null,
  },
];

describe("effectiveProjectRole", () => {
  it.each(PROJECT_CASES)("$title", ({ project, userId, expected }) => {
    expect(effectiveProjectRole(project, userId)).toBe(expected);
  });
});

const TEAM_CASES: (RoleCase & { team: Team | undefined; userId: number | null | undefined })[] = [
  { title: "missing team", team: undefined, userId: 200, expected: null },
  { title: "null user id", team: teamFixture(), userId: null, expected: null },
  { title: "undefined user id", team: teamFixture(), userId: undefined, expected: null },
  { title: "owner_id wins", team: teamFixture({ owner_id: 200 }), userId: 200, expected: "owner" },
  {
    title: "explicit member role",
    team: teamFixture({ members: [teamMember(7, "member")] }),
    userId: 7,
    expected: "member",
  },
  {
    title: "owner listed as a member still resolves to owner",
    team: teamFixture({ owner_id: 200, members: [teamMember(200, "viewer")] }),
    userId: 200,
    expected: "owner",
  },
  {
    title: "non-member, non-owner",
    team: teamFixture({ members: [teamMember(7, "member")] }),
    userId: 999,
    expected: null,
  },
];

describe("effectiveTeamRole", () => {
  it.each(TEAM_CASES)("$title", ({ team, userId, expected }) => {
    expect(effectiveTeamRole(team, userId)).toBe(expected);
  });
});