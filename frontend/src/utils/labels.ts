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

/** `in_progress` -> "In Progress" via the shared labels; unknown values are
 *  humanised rather than dropped (metadata is free-form server-side). */
function statusName(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  return STATUS_LABELS[value as TaskStatus] ?? value.replace(/_/g, " ");
}

function quoted(value: unknown): string | null {
  return typeof value === "string" && value ? `“${value}”` : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

/** Last-resort label for actions we don't know: "task.status_changed" ->
 *  "task status changed". */
function humanizeAction(action: string): string {
  return action.replace(/\./g, " ").replace(/_/g, " ").trim();
}

/**
 * One human-readable sentence per log row (spec Batch 6 §2): metadata is
 * woven in when present (task title, from/to status, member name/role);
 * everything falls back to a readable generic phrase. The single source for
 * every activity list — ActivityView, Dashboard and Project detail all
 * render through this (audit D1).
 */
export function activitySentence(log: ActivityLog): string {
  const meta = log.metadata ?? {};
  const title = quoted(meta.title);
  const name = quoted(meta.name);
  const what = title ?? name;

  switch (log.action) {
    case "task.status_changed": {
      const from = statusName(meta.from);
      const to = statusName(meta.to);
      const subject = title ?? "a task";
      return from && to
        ? `moved ${subject} from ${from} to ${to}`
        : `changed the status of ${subject}`;
    }
    case "task.created":
      return what ? `created ${what}` : "created a task";
    case "task.updated":
      return what ? `updated ${what}` : "updated a task";
    case "task.deleted":
      return what ? `deleted ${what}` : "deleted a task";
    case "task.moved":
      return what ? `moved ${what} on the board` : "moved a task on the board";
    case "task.assigned":
      return what ? `assigned ${what}` : "assigned a task";
    case "task.unassigned":
      return what ? `unassigned ${what}` : "unassigned a task";
    case "comment.added":
      return title ? `commented on ${title}` : "added a comment";
    case "comment.updated":
      return "updated a comment";
    case "comment.deleted":
      return "deleted a comment";
    case "attachment.uploaded":
      return title ? `uploaded an attachment to ${title}` : "uploaded an attachment";
    case "attachment.deleted":
      return "deleted an attachment";
    case "project.created":
      return name ? `created the project ${name}` : "created a project";
    case "project.updated":
      return name ? `updated the project ${name}` : "updated a project";
    case "project.deleted":
      return name ? `deleted the project ${name}` : "deleted a project";
    case "project.archived":
      return name ? `archived the project ${name}` : "archived a project";
    case "project.unarchived":
      return name ? `restored the project ${name}` : "restored a project";
    case "member.invited": {
      const who = str(meta.username);
      return who ? `invited ${who}` : "invited a member";
    }
    case "member.removed": {
      const who = str(meta.username);
      return who ? `removed ${who}` : "removed a member";
    }
    case "member.role_changed": {
      const who = str(meta.username);
      const role = str(meta.role);
      return who && role ? `changed ${who}'s role to ${role}` : "changed a member role";
    }
    case "team.created":
      return name ? `created the team ${name}` : "created a team";
    case "team.updated":
      return name ? `renamed the team to ${name}` : "updated a team";
    case "team.deleted":
      return name ? `deleted the team ${name}` : "deleted a team";
    default:
      return humanizeAction(log.action);
  }
}

export interface ActivityParts {
  /** Leading verb(s), e.g. "moved" — rendered quiet (ink-2). */
  verb: string;
  /** Everything after the first space, incl. woven metadata; "" when the
   *  sentence is verb-only — rendered medium (ink-1). */
  object: string;
}

/**
 * Split the sentence into verb / object so views can set the object in
 * ink-1 medium and the verb in ink-2 (plan §4.3). Derived from
 * {@link activitySentence} so every surface tells the same story.
 */
export function describeActivityParts(log: ActivityLog): ActivityParts {
  const sentence = activitySentence(log);
  const space = sentence.indexOf(" ");
  if (space === -1) return { verb: sentence, object: "" };
  return { verb: sentence.slice(0, space), object: sentence.slice(space + 1) };
}

/**
 * "1 comment" / "2 comments" — real pluralization for user-facing counts,
 * replacing the "(s)" shorthand that read as template output.
 */
export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

/** Quiet status dot per project status (plan §4.4 chip language). */
export const PROJECT_STATUS_DOT: Record<ProjectStatus, string> = {
  active: "bg-status-in-progress-dot",
  completed: "bg-status-completed-dot",
  archived: "bg-status-backlog-dot",
};