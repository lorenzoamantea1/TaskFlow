import { cn } from "@/utils/cn";
import { formatPercent } from "@/utils/dates";

export function ProgressBar({
  value,
  label,
  className,
  tone = "indigo",
  showLabel = true,
}: {
  /** 0..1 */
  value: number;
  label?: string;
  className?: string;
  tone?: "indigo" | "emerald" | "amber" | "red";
  showLabel?: boolean;
}) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const fills = {
    indigo: "bg-indigo-600",
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    red: "bg-red-500",
  };
  return (
    <div className={className}>
      {(label || showLabel) && (
        <div className="mb-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>{label ?? "Progress"}</span>
          <span className="tabular-nums">{formatPercent(clamped)}</span>
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={Math.round(clamped * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? "Progress"}
        className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
      >
        <div
          className={cn("h-full rounded-full transition-all", fills[tone])}
          style={{ width: `${clamped * 100}%` }}
        />
      </div>
    </div>
  );
}
