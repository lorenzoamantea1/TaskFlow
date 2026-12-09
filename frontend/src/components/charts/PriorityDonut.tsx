"use client";

import { useMemo } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { ChartTooltip } from "@/components/charts/ChartTooltip";
import {
  CHART_ANIMATION_MS,
  useChartPalette,
  usePrefersReducedMotion,
} from "@/components/charts/palette";
import { CHART_PRIORITY_COLOR, PRIORITY_LABELS } from "@/utils/labels";
import type { PriorityCount } from "@/types/api";

/**
 * "Tasks by priority" donut (plan §4.10 / §7): innerRadius 62%, 2px surface
 * segment borders, no active-sector blowout, custom legend (dot + label +
 * mono count) in the right column — labels carry the meaning, color never
 * does (§9.6). Loaded via next/dynamic `{ ssr: false }`.
 */
export default function PriorityDonut({
  data,
  summary,
}: {
  data: PriorityCount[];
  /** Text alternative for role="img" (plan §7). */
  summary?: string;
}) {
  const palette = useChartPalette();
  const reducedMotion = usePrefersReducedMotion();

  // Tooltip/legend labels come from the meaning map, not raw enum keys.
  const slices = useMemo(
    () =>
      data.map((entry) => ({
        ...entry,
        name: PRIORITY_LABELS[entry.priority],
      })),
    [data],
  );

  return (
    <div
      role={summary ? "img" : undefined}
      aria-label={summary}
      className="flex h-full flex-col items-center gap-4 sm:flex-row sm:gap-6"
    >
      <div className="h-32 w-full min-w-0 flex-1 sm:h-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="count"
              nameKey="name"
              innerRadius="62%"
              paddingAngle={2}
              stroke={palette.surface}
              strokeWidth={2}
              isAnimationActive={!reducedMotion}
              animationDuration={CHART_ANIMATION_MS}
            >
              {slices.map((entry) => (
                <Cell key={entry.priority} fill={palette.priority[entry.priority]} />
              ))}
            </Pie>
            <Tooltip
              content={
                <ChartTooltip
                  valueFormatter={(value) => `${value} tasks`}
                  colorFor={(entry) => {
                    const priority = (entry.payload as PriorityCount | undefined)?.priority;
                    return priority ? palette.priority[priority] : undefined;
                  }}
                />
              }
            />
          </PieChart>
        </ResponsiveContainer>
      </div>

      {/* Custom legend (plan §7): dot + label + mono value, right column. */}
      <ul className="grid w-full shrink-0 grid-cols-2 gap-x-6 gap-y-1.5 sm:w-40 sm:grid-cols-1">
        {data.map((entry) => (
          <li key={entry.priority} className="flex items-center gap-2 text-caption">
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: CHART_PRIORITY_COLOR[entry.priority] }}
            />
            <span className="truncate text-ink-2">{PRIORITY_LABELS[entry.priority]}</span>
            <span className="ml-auto font-mono text-caption font-medium tabular-nums text-ink-1">
              {entry.count}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

