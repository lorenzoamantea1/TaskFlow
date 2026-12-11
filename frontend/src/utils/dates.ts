import {
  differenceInCalendarDays,
  format,
  formatDistanceToNowStrict,
  parseISO,
} from "date-fns";
import type { TaskStatus } from "@/types/api";

/** Parse an ISO timestamp or `YYYY-MM-DD` date string safely. */
export function parseDate(value: string): Date | null {
  try {
    const parsed = parseISO(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  } catch {
    return null;
  }
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = parseDate(value);
  return date ? format(date, "MMM d, yyyy") : value;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = parseDate(value);
  return date ? format(date, "MMM d, yyyy · HH:mm") : value;
}

export function formatRelative(value: string | null | undefined): string {
  if (!value) return "—";
  const date = parseDate(value);
  // addSuffix renders "… ago" for the past and "in …" for the future — the
  // hand-rolled suffix used to print "3 hours ago" for skewed future stamps
  // (audit-8 P3-4).
  return date ? formatDistanceToNowStrict(date, { addSuffix: true }) : value;
}

/**
 * Current **UTC** calendar day as `YYYY-MM-DD`.
 *
 * Due-date/overdue semantics are UTC-based across the whole stack: the
 * server's `?overdue=true` filter, the analytics overdue counts, and the
 * notification scan all compare against the current UTC date. Using the
 * browser-local day here made the board filter, search filter, and dashboard
 * disagree with the server for part of every day in non-UTC zones (audit-8
 * P2-1). `differenceInCalendarDays` on two date-only strings stays exact
 * regardless of the viewer's offset.
 */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isOverdueDate(
  dueDate: string | null | undefined,
  status?: TaskStatus,
): boolean {
  if (!dueDate) return false;
  if (status === "completed") return false;
  const due = parseDate(dueDate);
  if (!due) return false;
  return differenceInCalendarDays(parseDate(todayIso()) ?? new Date(), due) > 0;
}

export function daysUntil(dueDate: string | null | undefined): number | null {
  if (!dueDate) return null;
  const due = parseDate(dueDate);
  if (!due) return null;
  return differenceInCalendarDays(due, parseDate(todayIso()) ?? new Date());
}

export function dueLabel(dueDate: string | null | undefined): string {
  const days = daysUntil(dueDate);
  if (days === null) return "No due date";
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  if (days > 1) return `Due in ${days} days`;
  const overdue = Math.abs(days);
  return `${overdue} day${overdue === 1 ? "" : "s"} overdue`;
}

/** `2026-12-03` -> `Dec 3` (used on chart axes). */
export function shortWeekLabel(iso: string): string {
  const date = parseDate(iso);
  return date ? format(date, "MMM d") : iso;
}

export function formatHours(hours: number | null | undefined): string {
  if (hours === null || hours === undefined) return "—";
  if (hours < 1) return "<1h";
  if (hours < 24) return `${Math.round(hours)}h`;
  return `${(hours / 24).toFixed(1)}d`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${Math.round(value * 100)}%`;
}
