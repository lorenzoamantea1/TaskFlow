import type { ReactNode } from "react";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";
import { cn } from "@/utils/cn";

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} />;
}

export function SkeletonCard() {
  return (
    <div className="card space-y-3 p-4">
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-2/3" />
      <Skeleton className="h-2 w-full" />
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, index) => (
        <Skeleton key={index} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function SkeletonStats({ cards = 4 }: { cards?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: cards }).map((_, index) => (
        <Skeleton key={index} className="h-24 w-full" />
      ))}
    </div>
  );
}

function IconSquircle({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "danger";
}) {
  return (
    <span
      className={cn(
        "grid h-10 w-10 shrink-0 place-items-center rounded-lg",
        tone === "danger" ? "bg-danger-tint text-danger-text" : "bg-surface-2 text-ink-3",
      )}
    >
      {children}
    </span>
  );
}

/**
 * Empty / error states (plan §5.9). `borderless` is for in-section use;
 * the bordered card variant is reserved for page-level empties.
 */
export function EmptyState({
  title,
  description,
  action,
  icon,
  className,
  variant = "card",
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
  variant?: "card" | "borderless";
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-3 px-6 py-10 text-center",
        variant === "card" && "card py-12",
        className,
      )}
    >
      <IconSquircle>{icon ?? <Inbox className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}</IconSquircle>
      <div>
        <p className="text-body font-semibold text-ink-1">{title}</p>
        {description && (
          <p className="mx-auto mt-1 max-w-sm text-ui text-ink-3">{description}</p>
        )}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
  retrying = false,
  className,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "card flex flex-col items-center gap-3 px-6 py-10 text-center",
        className,
      )}
    >
      <IconSquircle tone="danger">
        <AlertTriangle className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
      </IconSquircle>
      <div>
        <p className="text-body font-semibold text-ink-1">{title}</p>
        <p className="mx-auto mt-1 max-w-sm text-ui text-ink-3">
          {message ?? "The request could not be completed."}
        </p>
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} disabled={retrying} className="btn btn-secondary">
          <RefreshCw
            className={cn("h-4 w-4", retrying && "animate-spin")}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          {retrying ? "Retrying…" : "Retry"}
        </button>
      )}
    </div>
  );
}

/**
 * Compact inline pair for query-backed sections (plan §5.9): every section
 * gets its own loading/empty/error treatment instead of a page-wide blank.
 */
export function InlineEmpty({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-2 px-4 py-8 text-center", className)}>
      <IconSquircle>{icon ?? <Inbox className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}</IconSquircle>
      <p className="text-body font-semibold text-ink-1">{title}</p>
      {description && <p className="max-w-sm text-ui text-ink-3">{description}</p>}
      {action}
    </div>
  );
}

export function InlineError({
  title = "Couldn’t load this section",
  message,
  onRetry,
  retrying = false,
  className,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn("flex flex-col items-center gap-2 px-4 py-8 text-center", className)}
    >
      <IconSquircle tone="danger">
        <AlertTriangle className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
      </IconSquircle>
      <p className="text-body font-semibold text-ink-1">{title}</p>
      {message && <p className="max-w-sm text-ui text-ink-3">{message}</p>}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="btn btn-secondary mt-1"
        >
          <RefreshCw
            className={cn("h-4 w-4", retrying && "animate-spin")}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          {retrying ? "Retrying…" : "Retry"}
        </button>
      )}
    </div>
  );
}