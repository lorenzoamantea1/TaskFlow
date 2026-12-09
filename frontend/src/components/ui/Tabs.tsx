"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { CountChip } from "@/components/ui/Badge";
import { cn } from "@/utils/cn";

/**
 * Underline tabs (plan §5.6): a 40px row over a hairline; the active item
 * carries a 2px accent underline. Chrome never uses a filled pill — one
 * active language for selection (fill + rail lives in the sidebar).
 */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
  label,
}: {
  tabs: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  /** Accessible name for the button group. */
  label?: string;
}) {
  return (
    <div
      // Plain toggle-button group rather than the full ARIA tabs pattern:
      // panels are not tabpanels here and arrow-key roving would add little.
      role="group"
      aria-label={label}
      className={cn("flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-line", className)}
    >
      {tabs.map((tab) => {
        const active = value === tab.value;
        return (
          <button
            key={tab.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(tab.value)}
            className={cn(
              "relative -mb-px flex h-10 items-center gap-1.5 px-0.5 text-ui font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              active ? "text-ink-1" : "text-ink-2 hover:text-ink-1",
            )}
          >
            {tab.label}
            {typeof tab.count === "number" && <CountChip>{tab.count}</CountChip>}
            {active && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-accent"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-ui text-ink-2">
      <span className="num">
        {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn btn-secondary px-2"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
        <span className="num">
          Page {page} / {pageCount}
        </span>
        <button
          type="button"
          className="btn btn-secondary px-2"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= pageCount}
          aria-label="Next page"
        >
          <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}