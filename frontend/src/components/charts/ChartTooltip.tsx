import type { ReactNode } from "react";

/*
 * Custom Recharts tooltip (plan §7): surface sheet, hairline border, e2
 * elevation, 12px; 11px uppercase --ink-3 label; value rows of dot + series
 * label + mono number. Replaces the old inline `contentStyle` objects.
 *
 * Passed to `<Tooltip content={<ChartTooltip … />} />`; Recharts clones the
 * element and injects `active` / `payload` / `label`. Colors arrive either
 * from the entry itself (series stroke / cell fill) or via `colorFor` when
 * the chart paints per-category (donut cells).
 */

export interface ChartTooltipEntry {
  name?: string | number;
  value?: string | number;
  color?: string;
  fill?: string;
  payload?: unknown;
}

export interface ChartTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<ChartTooltipEntry>;
  label?: string | number;
  /** Renders the axis label (e.g. `Week of Sep 21`). */
  labelFormatter?: (label: string | number) => ReactNode;
  /** Renders a value (e.g. `12 tasks`). */
  valueFormatter?: (value: string | number) => ReactNode;
  /** Resolves the swatch color per entry; defaults to the entry's own paint. */
  colorFor?: (entry: ChartTooltipEntry) => string | undefined;
}

export function ChartTooltip({
  active,
  payload,
  label,
  labelFormatter,
  valueFormatter,
  colorFor,
}: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="min-w-32 rounded-lg border border-line bg-surface px-3 py-2 shadow-e2">
      {label !== undefined && label !== null && label !== "" && (
        <p className="text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
          {labelFormatter ? labelFormatter(label) : label}
        </p>
      )}
      <ul className={label === undefined || label === null || label === "" ? undefined : "mt-1.5"}>
        {payload.map((entry, index) => {
          const color = colorFor?.(entry) ?? entry.color ?? entry.fill;
          return (
            <li key={index} className="flex items-center gap-2 py-0.5 text-caption">
              {color !== undefined && (
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
              )}
              <span className="text-ink-2">{entry.name}</span>
              <span className="ml-auto pl-4 font-mono text-caption font-medium tabular-nums text-ink-1">
                {valueFormatter ? valueFormatter(entry.value ?? "") : entry.value}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}