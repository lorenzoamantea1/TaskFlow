import type { ReactNode } from "react";
import { cn } from "@/utils/cn";

/*
 * Badge / chip primitives (plan §5.4).
 *
 * Colour comes from meaning-keyed maps in utils/labels.ts (verified
 * text-on-tint pairs + 25% hue ring), never from a raw ramp. `tone` remains
 * for generic accents and is mapped onto the semantic pairs.
 */
type Tone =
  | "slate"
  | "indigo"
  | "emerald"
  | "amber"
  | "red"
  | "sky"
  | "violet";

const TONES: Record<Tone, string> = {
  slate:
    "bg-status-backlog-tint text-status-backlog-text ring-status-backlog-dot/25",
  indigo:
    "bg-status-in-progress-tint text-status-in-progress-text ring-status-in-progress-dot/25",
  emerald:
    "bg-status-completed-tint text-status-completed-text ring-status-completed-dot/25",
  amber:
    "bg-status-in-review-tint text-status-in-review-text ring-status-in-review-dot/25",
  red: "bg-prio-urgent-tint text-prio-urgent-text ring-prio-urgent-dot/25",
  sky: "bg-status-todo-tint text-status-todo-text ring-status-todo-dot/25",
  violet:
    "bg-status-backlog-tint text-status-backlog-text ring-status-backlog-dot/25",
};

export function Badge({
  children,
  className,
  tone = "slate",
  ring = true,
}: {
  children: ReactNode;
  className?: string;
  tone?: Tone;
  ring?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-micro font-medium",
        ring && "ring-1 ring-inset",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function PillBadge({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-micro font-medium ring-1 ring-inset",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Dot + label meta variant (plan §5.4): 6px dot + 11px ink-2 label, no tint. */
export function DotBadge({
  dotClass,
  children,
  className,
}: {
  dotClass: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-caption text-ink-2", className)}>
      <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotClass)} />
      {children}
    </span>
  );
}

/** Count chip (tab counts, column counts, plan §5.4). */
export function CountChip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-surface-2 px-1 font-mono text-[11px] font-medium tabular-nums text-ink-3",
        className,
      )}
    >
      {children}
    </span>
  );
}