import type {
  ActivityLog,
  NotificationType,
  Priority,
  ProjectStatus,
  Role,
  TaskStatus,
} from "@/types/api";
import { COLUMN_TITLES } from "@/utils/kanban";

export const STATUS_LABELS: Record<TaskStatus, string> = {
  backlog: COLUMN_TITLES.backlog,
  todo: COLUMN_TITLES.todo,
  in_progress: COLUMN_TITLES.in_progress,
  in_review: COLUMN_TITLES.in_review,
  completed: COLUMN_TITLES.completed,
};

export const STATUS_DOT: Record<TaskStatus, string> = {
  backlog: "bg-slate-400",
  todo: "bg-slate-400",
  in_progress: "bg-indigo-500",
  in_review: "bg-amber-500",
  completed: "bg-emerald-500",
};

export const STATUS_BADGE: Record<TaskStatus, string> = {
  backlog:
    "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
  todo:
    "bg-slate-50 text-slate-600 ring-slate-200 dark:bg-slate-800/60 dark:text-slate-300 dark:ring-slate-700",
  in_progress:
    "bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:ring-indigo-900",
  in_review:
    "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:ring-amber-900",
  completed:
    "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900",
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export const PRIORITY_BADGE: Record<Priority, string> = {
  low: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
  medium:
    "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950 dark:text-sky-300 dark:ring-sky-900",
  high: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:ring-amber-900",
  urgent:
    "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950 dark:text-red-300 dark:ring-red-900",
};

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  active: "Active",
  completed: "Completed",
  archived: "Archived",
};

export const PROJECT_STATUS_BADGE: Record<ProjectStatus, string> = {
  active:
    "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:ring-emerald-900",
  completed:
    "bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:ring-indigo-900",
  archived:
    "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  viewer: "Viewer",
};

export const ROLE_BADGE: Record<Role, string> = {
  owner:
    "bg-slate-900 text-slate-50 ring-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:ring-slate-200",
  admin:
    "bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:ring-indigo-900",
  member:
    "bg-sky-100 text-sky-700 ring-sky-200 dark:bg-sky-950 dark:text-sky-300 dark:ring-sky-900",
  viewer:
    "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
};

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  assignment: "Assignment",
  deadline: "Deadline",
  overdue: "Overdue",
  comment: "Comment",
  invitation: "Invitation",
  status_change: "Status change",
  mention: "Mention",
};

export function initials(name: string | null | undefined): string {
  if (!name) return "?";
  const parts = name.trim().split(/[\s_.-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const ACTIVITY_PHRASES: Record<string, string> = {
  "project.created": "created the project",
  "project.updated": "updated the project",
  "project.deleted": "deleted the project",
  "project.archived": "archived the project",
  "project.unarchived": "restored the project",
  "task.created": "created a task",
  "task.updated": "updated a task",
  "task.deleted": "deleted a task",
  "task.status_changed": "changed a task status",
  "task.moved": "moved a task on the board",
  "task.assigned": "assigned a task",
  "task.unassigned": "unassigned a task",
  "comment.added": "commented",
  "comment.deleted": "deleted a comment",
  "attachment.uploaded": "uploaded an attachment",
  "attachment.deleted": "deleted an attachment",
  "member.invited": "invited a member",
  "member.removed": "removed a member",
  "member.role_changed": "changed a member role",
  "team.created": "created a team",
  "team.updated": "updated a team",
  "team.deleted": "deleted a team",
};

export function describeActivity(log: ActivityLog): string {
  const phrase = ACTIVITY_PHRASES[log.action] ?? log.action.replace(".", " ");
  const metadata = log.metadata ?? {};
  const details: string[] = [];
  if (typeof metadata.from === "string" && typeof metadata.to === "string") {
    const from = STATUS_LABELS[metadata.from as TaskStatus] ?? metadata.from;
    const to = STATUS_LABELS[metadata.to as TaskStatus] ?? metadata.to;
    details.push(`${from} → ${to}`);
  }
  if (typeof metadata.title === "string") details.push(`“${metadata.title}”`);
  if (typeof metadata.name === "string") details.push(`“${metadata.name}”`);
  if (typeof metadata.role === "string") details.push(`role: ${metadata.role}`);
  const suffix = details.length > 0 ? ` (${details.join(", ")})` : "";
  return `${phrase}${suffix}`;
}
