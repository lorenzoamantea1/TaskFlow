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

/*
 * Meaning-keyed annotation classes (plan §2.1 / §5.4): every badge is a
 * verified text-on-tint pair plus a 1px inset ring of the same hue at 25%;
 * dots are the chart palette so badges, columns and charts never diverge.
 * backlog and todo carry distinct dots (#7a8087 vs #6e93b8).
 */
export const STATUS_DOT: Record<TaskStatus, string> = {
  backlog: "bg-status-backlog-dot",
  todo: "bg-status-todo-dot",
  in_progress: "bg-status-in-progress-dot",
  in_review: "bg-status-in-review-dot",
  completed: "bg-status-completed-dot",
};

export const STATUS_BADGE: Record<TaskStatus, string> = {
  backlog:
    "bg-status-backlog-tint text-status-backlog-text ring-status-backlog-dot/25",
  todo: "bg-status-todo-tint text-status-todo-text ring-status-todo-dot/25",
  in_progress:
    "bg-status-in-progress-tint text-status-in-progress-text ring-status-in-progress-dot/25",
  in_review:
    "bg-status-in-review-tint text-status-in-review-text ring-status-in-review-dot/25",
  completed:
    "bg-status-completed-tint text-status-completed-text ring-status-completed-dot/25",
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export const PRIORITY_DOT: Record<Priority, string> = {
  low: "bg-prio-low-dot",
  medium: "bg-prio-medium-dot",
  high: "bg-prio-high-dot",
  urgent: "bg-prio-urgent-dot",
};

export const PRIORITY_BADGE: Record<Priority, string> = {
  low: "bg-prio-low-tint text-prio-low-text ring-prio-low-dot/25",
  medium: "bg-prio-medium-tint text-prio-medium-text ring-prio-medium-dot/25",
  high: "bg-prio-high-tint text-prio-high-text ring-prio-high-dot/25",
  urgent: "bg-prio-urgent-tint text-prio-urgent-text ring-prio-urgent-dot/25",
};

/*
 * Chart palette (plan §2.1/§7): the single token-sourced map shared by
 * badges' dots, board dots and Recharts — the old hardcoded hexes in
 * AnalyticsView/DashboardView are gone. Values are CSS variables: DOM
 * consumers (legend dots, tooltip swatches, bar lists) use them directly and
 * flip with the theme for free; SVG consumers go through
 * components/charts/palette.tsx, which resolves them via getComputedStyle
 * (§7) so light AND dark read correctly.
 */
export const CHART_STATUS_COLOR: Record<TaskStatus, string> = {
  backlog: "var(--status-backlog-dot)",
  todo: "var(--status-todo-dot)",
  in_progress: "var(--status-in-progress-dot)",
  in_review: "var(--status-in-review-dot)",
  completed: "var(--status-completed-dot)",
};

export const CHART_PRIORITY_COLOR: Record<Priority, string> = {
  low: "var(--prio-low-dot)",
  medium: "var(--prio-medium-dot)",
  high: "var(--prio-high-dot)",
  urgent: "var(--prio-urgent-dot)",
};

/** The one signal hue for the primary data series (area/line strokes). */
export const CHART_SERIES_COLOR = "var(--accent)";

/** Annotation hue for overdue/danger series marks. */
export const CHART_DANGER_COLOR = "var(--danger)";

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  active: "Active",
  completed: "Completed",
  archived: "Archived",
};

export const PROJECT_STATUS_BADGE: Record<ProjectStatus, string> = {
  active:
    "bg-status-in-progress-tint text-status-in-progress-text ring-status-in-progress-dot/25",
  completed:
    "bg-status-completed-tint text-status-completed-text ring-status-completed-dot/25",
  archived:
    "bg-status-backlog-tint text-status-backlog-text ring-status-backlog-dot/25",
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  viewer: "Viewer",
};

export const ROLE_BADGE: Record<Role, string> = {
  owner: "bg-ink-1 text-canvas ring-ink-1",
  admin: "bg-accent-soft text-accent-strong ring-accent/25",
  member: "bg-status-todo-tint text-status-todo-text ring-status-todo-dot/25",
  viewer: "bg-status-backlog-tint text-status-backlog-text ring-status-backlog-dot/25",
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

export interface ActivityParts {
  /** Leading verb(s), e.g. "created" — rendered quiet (ink-2). */
  verb: string;
  /** Everything after the first space incl. metadata suffix; "" when the
   *  phrase is verb-only (e.g. "commented") — rendered medium (ink-1). */
  object: string;
}

/**
 * Split an activity phrase into verb / object so views can set the object in
 * ink-1 medium and the verb in ink-2 (plan §4.3). `describeActivity` stays
 * the flat-string API for callers that don't need the split.
 */
export function describeActivityParts(log: ActivityLog): ActivityParts {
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
  const space = phrase.indexOf(" ");
  if (space === -1) return { verb: phrase, object: "" };
  return { verb: phrase.slice(0, space), object: `${phrase.slice(space + 1)}${suffix}` };
}

export function describeActivity(log: ActivityLog): string {
  const { verb, object } = describeActivityParts(log);
  return object ? `${verb} ${object}` : verb;
}