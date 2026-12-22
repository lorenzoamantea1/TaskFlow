import { cn } from "@/utils/cn";
import { formatPercent } from "@/utils/dates";

export function ProgressBar({
  value,
  label,
  className,
  tone = "indigo",
  size = "md",
  showLabel = true,
}: {
  /** 0..1 */
  value: number;
  label?: string;
  className?: string;
  tone?: "indigo" | "emerald" | "amber" | "red";
  /** `sm` = 4px track (plan §4.10 compact lists), `md` = 8px default. */
  size?: "sm" | "md";
  showLabel?: boolean;
}) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const fills = {
    indigo: "bg-accent",
    emerald: "bg-status-completed-dot",
    amber: "bg-status-in-review-dot",
    red: "bg-prio-urgent-dot",
  };
  return (
    <div className={className}>
      {/* `showLabel` gates the visible label/percent row; `label` always
          names the bar for assistive tech even when the row is hidden (callers
          that render their own counts/percent beside the bar set showLabel
          false so the same numbers are not announced twice). */}
      {showLabel && (
        <div className="mb-1 flex items-center justify-between text-caption text-ink-3">
          <span>{label ?? "Progress"}</span>
          <span className="num text-caption">{formatPercent(clamped)}</span>
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={Math.round(clamped * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? "Progress"}
        className={cn(
          "w-full overflow-hidden rounded-full bg-surface-2",
          size === "sm" ? "h-1" : "h-2",
        )}
      >
        <div
          className={cn("h-full w-full origin-left rounded-full transition-transform", fills[tone])}
          style={{ transform: `scaleX(${clamped})` }}
        />
      </div>
    </div>
  );
}