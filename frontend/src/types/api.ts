/**
 * Hand-written types mirroring API_CONTRACT.md exactly (snake_case fields).
 *
 * Exception (§5.7 dead-code audit): response fields that no view consumes
 * are omitted here and flagged with a comment at their interface — the
 * server still sends them; re-add a field when the UI starts using it.
 */

export type TaskStatus =
  | "backlog"
  | "todo"
  | "in_progress"
  | "in_review"
  | "completed";

export type Priority = "low" | "medium" | "high" | "urgent";

export type ProjectStatus = "active" | "completed" | "archived";

export type Role = "owner" | "admin" | "member" | "viewer";

export type NotificationType =
  | "assignment"
  | "deadline"
  | "overdue"
  | "comment"
  | "invitation"
  | "status_change"
  | "mention";

export type TaskSortField =
  | "created_at"
  | "updated_at"
  | "due_date"
  | "priority"
  | "position"
  | "title";

export type SortOrder = "asc" | "desc";

/** Compact user reference embedded in tasks / comments / activity. */
export interface UserRef {
  id: number;
  username: string;
  avatar_url?: string | null;
}

export interface User {
  id: number;
  username: string;
  email: string;
  avatar_url: string | null;
  is_verified: boolean;
  is_admin: boolean;
  created_at: string;
  updated_at: string;
}

/** One row of the administration directory (/api/admin/users). */
export interface AdminUser {
  id: number;
  username: string;
  email: string;
  avatar_url: string | null;
  is_admin: boolean;
  is_verified: boolean;
  failed_logins: number;
  locked_until: string | null;
  closed_at: string | null;
  created_at: string;
}

/** Query filters for the administration directory (/api/admin/users). */
export interface AdminUserFilters {
  q?: string;
  page?: number;
  page_size?: number;
  sort?: string;
  order?: string;
}

/** Platform counters + the 14-day signup series for /admin. */
export interface AdminOverview {
  counts: {
    users: number;
    projects: number;
    tasks: number;
    teams: number;
    comments: number;
  };
  locked_accounts: number;
  unverified_accounts: number;
  signups: { date: string; count: number }[];
}

export interface ProjectMember {
  user_id: number;
  username: string;
  avatar_url: string | null;
  role: Role;
}

export interface Project {
  id: number;
  name: string;
  description: string | null;
  owner_id: number;
  team_id: number | null;
  status: ProjectStatus;
  priority: Priority;
  start_date: string | null;
  deadline: string | null;
  created_at: string;
  updated_at: string;
  progress: number;
  task_count: number;
  completed_task_count: number;
  members: ProjectMember[];
}

export interface Task {
  id: number;
  project_id: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  due_date: string | null;
  assigned_user_id: number | null;
  assignee: UserRef | null;
  tags: string[];
  position: number;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  comment_count: number;
  attachment_count: number;
}

export interface Tag {
  id: number;
  name: string;
}

export interface TeamMember {
  user_id: number;
  username: string;
  email: string;
  avatar_url: string | null;
  role: Role;
  joined_at: string;
}

export interface Team {
  id: number;
  name: string;
  description: string | null;
  owner_id: number;
  created_at: string;
  members: TeamMember[];
}

export interface Comment {
  id: number;
  task_id: number;
  user_id: number;
  author: UserRef;
  content: string;
  created_at: string;
  /** ISO-8601 UTC once edited; null when the comment was never modified. */
  edited_at: string | null;
  /** Not present in the API payload; carried for cache routing when known. */
  project_id?: number;
}

/** Per-task checklist item (Batch 6). Ordered by `position` ascending. */
export interface Subtask {
  id: number;
  task_id: number;
  title: string;
  done: boolean;
  position: number;
  created_at: string;
}

export interface AppNotification {
  id: number;
  title: string;
  message: string;
  type: NotificationType;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export interface Attachment {
  id: number;
  task_id: number;
  uploaded_by: number;
  uploader: { id: number; username: string };
  filename: string;
  mime_type: string;
  file_size: number;
  created_at: string;
}

export type ActivityAction =
  | "project.created"
  | "project.updated"
  | "project.deleted"
  | "project.archived"
  | "project.unarchived"
  | "task.created"
  | "task.updated"
  | "task.deleted"
  | "task.status_changed"
  | "task.moved"
  | "task.assigned"
  | "task.unassigned"
  | "comment.added"
  | "comment.updated"
  | "comment.deleted"
  | "attachment.uploaded"
  | "attachment.deleted"
  | "member.invited"
  | "member.removed"
  | "member.role_changed"
  | "team.created"
  | "team.updated"
  | "team.deleted";

export interface ActivityLog {
  id: number;
  user_id: number;
  actor: UserRef;
  project_id: number | null;
  task_id: number | null;
  action: ActivityAction | string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface Pagination {
  total: number;
  page: number;
  page_size: number;
}

export interface Paginated<T> extends Pagination {
  items: T[];
}

export interface NotificationList extends Paginated<AppNotification> {
  unread_count: number;
}

export interface AuthSession {
  user: User;
  access_token: string;
  refresh_token: string;
}

export interface TokenPair {
  access_token: string;
  refresh_token: string;
}

export interface ForgotPasswordResponse {
  ok: boolean;
  debug_token?: string;
}

export interface UpcomingDeadline {
  task_id: number;
  title: string;
  due_date: string;
  project_id: number;
  project_name: string;
  assignee: UserRef | null;
}

export interface AnalyticsOverview {
  total_projects: number;
  active_tasks: number;
  completed_tasks: number;
  overdue_tasks: number;
  upcoming_deadlines: UpcomingDeadline[];
  recent_activity: ActivityLog[];
  tasks_completed_last_7_days: number;
  tasks_completed_last_30_days: number;
  avg_completion_hours: number;
  completion_rate: number;
}

export interface WeekCount {
  week_start: string;
  count: number;
}

export interface StatusCount {
  status: TaskStatus;
  count: number;
}

export interface PriorityCount {
  priority: Priority;
  count: number;
}

export interface AnalyticsTasks {
  completed_per_week: WeekCount[];
  created_per_status: StatusCount[];
  tasks_by_priority: PriorityCount[];
  overdue_percentage: number;
  avg_completion_hours: number;
  total_created_last_30_days: number;
  total_completed_last_30_days: number;
}

export interface AnalyticsProjectRow {
  project_id: number;
  name: string;
  // The server also sends `status` and `deadline` (API_CONTRACT §Analytics);
  // no view consumes them, so they are omitted (dead-code audit §5.7).
  total_tasks: number;
  completed_tasks: number;
  completion_percentage: number;
  overdue_percentage: number;
}

export interface AnalyticsProjectsResponse {
  items: AnalyticsProjectRow[];
}

export interface TeamMemberStats {
  user_id: number;
  username: string;
  tasks_assigned: number;
  tasks_completed: number;
  overdue: number;
  avg_completion_hours: number;
}

export interface AnalyticsTeam {
  members: TeamMemberStats[];
  team_avg_completion_hours: number;
  // The server also sends `completed_per_user_per_week` (API_CONTRACT
  // §Analytics); no view consumes it, so it is omitted (dead-code audit §5.7).
}

/* ---------------------------- request payloads ---------------------------- */

export interface ProjectCreateInput {
  name: string;
  description?: string | null;
  priority?: Priority;
  start_date?: string | null;
  deadline?: string | null;
  team_id?: number | null;
}

export interface ProjectUpdateInput extends ProjectCreateInput {
  status?: ProjectStatus;
}

export interface TaskCreateInput {
  project_id: number;
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: Priority;
  due_date?: string | null;
  assigned_user_id?: number | null;
  tags?: string[];
}

export interface TaskUpdateInput {
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: Priority;
  due_date?: string | null;
  assigned_user_id?: number | null;
  tags?: string[];
}

export interface TaskMoveInput {
  status: TaskStatus;
  position: number;
}

export interface TaskListFilters {
  q?: string;
  project_id?: number;
  assignee_id?: number | "none";
  status?: TaskStatus[];
  priority?: Priority[];
  due_before?: string;
  due_after?: string;
  overdue?: boolean;
  tag?: string;
  sort?: TaskSortField;
  order?: SortOrder;
  page?: number;
  page_size?: number;
}

export interface ProjectListFilters {
  status?: ProjectStatus;
  priority?: Priority;
  team_id?: number;
  q?: string;
  page?: number;
  page_size?: number;
}

export interface NotificationListFilters {
  unread_only?: boolean;
  /** Restrict to these notification types (csv on the wire). */
  type?: NotificationType[];
  page?: number;
  page_size?: number;
}

export interface ProfileUpdateInput {
  username?: string;
  avatar_url?: string | null;
}

export interface SubtaskCreateInput {
  title: string;
}

export interface SubtaskUpdateInput {
  title?: string;
  done?: boolean;
}

export interface ActivityListFilters {
  project_id?: number;
  task_id?: number;
  limit?: number;
}

export interface TeamCreateInput {
  name: string;
  description?: string | null;
  members?: { email: string; role: Role }[];
}

/** PUT /api/teams/{id} — partial update; the server applies only present
 *  fields and rejects an empty body (422). `description: null` clears it. */
export interface TeamUpdateInput {
  name?: string;
  description?: string | null;
}

/* ------------------------------ websocket ------------------------------ */

export type WsEventType =
  | "task.created"
  | "task.updated"
  | "task.moved"
  | "task.deleted"
  | "project.updated"
  | "comment.new"
  | "comment.updated"
  | "notification.new"
  | "notification.updated"
  | "notification.deleted"
  | "pong";

export interface WsEvent {
  type: WsEventType;
  project_id?: number | null;
  payload: unknown;
  timestamp?: string;
}

export const TASK_STATUSES: TaskStatus[] = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "completed",
];

export const PRIORITIES: Priority[] = ["low", "medium", "high", "urgent"];

export const PROJECT_STATUSES: ProjectStatus[] = [
  "active",
  "completed",
  "archived",
];

export const ROLES: Role[] = ["owner", "admin", "member", "viewer"];

export const NOTIFICATION_TYPES: NotificationType[] = [
  "assignment",
  "deadline",
  "overdue",
  "comment",
  "invitation",
  "status_change",
  "mention",
];
