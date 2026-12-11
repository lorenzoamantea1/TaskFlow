import type { ReactNode } from "react";
import Link from "next/link";

/* Page-level building blocks (plan §3.3): quiet hierarchy — hairline
   breadcrumb meta, 24px page title, 13px description, right-aligned actions. */

export function PageHeader({
  title,
  description,
  actions,
  breadcrumbs,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  breadcrumbs?: ReactNode;
}) {
  return (
    <div className="mb-6">
      {breadcrumbs && (
        <nav aria-label="Breadcrumb" className="mb-1.5 text-micro text-ink-3">
          {breadcrumbs}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-[-0.01em] text-ink-1">
            {title}
          </h1>
          {description && (
            <p className="mt-1 max-w-2xl text-ui text-ink-3">{description}</p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function SectionCard({
  title,
  description,
  actions,
  children,
  className,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card p-5 ${className ?? ""}`}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-base font-semibold text-ink-1">{title}</h2>}
            {description && (
              <p className="mt-0.5 text-caption text-ink-3">{description}</p>
            )}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
  icon,
  href,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "danger" | "success" | "info";
  icon?: ReactNode;
  /** Whole-card deep link: same anatomy, plus hover/focus affordances. */
  href?: string;
}) {
  const tones = {
    default: "text-ink-1",
    danger: "text-danger-text",
    success: "text-success-text",
    info: "text-accent-strong",
  };
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
          {label}
        </p>
        <span className="text-ink-3">{icon}</span>
      </div>
      <p className={`mt-2 text-stat font-semibold tabular-nums ${tones[tone]}`}>{value}</p>
      {hint && <p className="mt-1 text-caption text-ink-3">{hint}</p>}
    </>
  );
  if (href) {
    return (
      <Link
        href={href}
        aria-label={`${label}: ${value}. Open details.`}
        className="card card-hover block p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {body}
      </Link>
    );
  }
  return <div className="card p-4">{body}</div>;
}