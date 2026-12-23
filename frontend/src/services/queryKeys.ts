import type {
  AdminUserFilters,
  NotificationListFilters,
  TaskListFilters,
} from "@/types/api";

export const queryKeys = {
  projects: (filters: object = {}) =>
    ["projects", filters] as const,
  projectsAll: ["projects"] as const,
  project: (projectId: number | string) => ["project", Number(projectId)] as const,

  /** Board list: every task of a project (contract: not paginated). */
  projectTasks: (projectId: number | string) =>
    ["tasks", Number(projectId)] as const,
  tasks: (filters: TaskListFilters = {}) => ["tasks", "list", filters] as const,
  /** Prefix of every tasks(filters) key — the global /search page (1.6). */
  tasksListAll: ["tasks", "list"] as const,
  task: (taskId: number | string) => ["task", Number(taskId)] as const,

  comments: (taskId: number | string) => ["comments", Number(taskId)] as const,
  /** Batch 6: per-task checklist items. */
  subtasks: (taskId: number | string) => ["subtasks", Number(taskId)] as const,
  attachments: (taskId: number | string) =>
    ["attachments", Number(taskId)] as const,
  tags: (projectId: number | string) => ["tags", Number(projectId)] as const,

  notifications: (filters: NotificationListFilters = {}) =>
    ["notifications", "list", filters] as const,
  notificationsAll: ["notifications"] as const,
  unreadCount: ["notifications", "unread-count"] as const,

  teams: (filters: Record<string, unknown> = {}) => ["teams", filters] as const,
  teamsAll: ["teams"] as const,

  adminOverview: ["admin", "overview"] as const,
  adminUsers: (filters: AdminUserFilters = {}) => ["admin", "users", filters] as const,
  /** Prefix of every admin key — the row controls invalidate it wholesale. */
  adminAll: ["admin"] as const,
  team: (teamId: number | string) => ["team", Number(teamId)] as const,

  projectActivity: (projectId: number | string) =>
    ["activity", "project", Number(projectId)] as const,
  /** Batch 6: global activity feed (GET /api/activity). */
  activityGlobal: (filters: object = {}) => ["activity", "global", filters] as const,

  analytics: (name: "overview" | "tasks" | "projects" | "team") =>
    ["analytics", name] as const,
  analyticsAll: ["analytics"] as const,
};
