"use client";

import { useId, useMemo } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTooltip } from "@/components/charts/ChartTooltip";
import {
  CHART_ANIMATION_MS,
  chartAxis,
  sampleTickValues,
  useChartPalette,
  usePrefersReducedMotion,
} from "@/components/charts/palette";
import { shortWeekLabel } from "@/utils/dates";
import type { WeekCount } from "@/types/api";

/**
 * "Completed per week" area chart (plan §4.3 / §4.10 / §7) — the one chart
 * shared by the dashboard and analytics.
 *
 * §7 language: horizontal-only hairline gridlines, sparse mono time ticks
 * (≤6, first+last kept), accent 2px stroke over a 14%→0 accent gradient,
 * 3px last-point dot, custom ChartTooltip, entrance motion ≤240ms and
 * collapsed under prefers-reduced-motion. Loaded via next/dynamic
 * `{ ssr: false }` from both pages (IMPROVEMENT_PLAN §4.7a).
 */
export default function ThroughputChart({
  data,
  summary,
}: {
  data: WeekCount[];
  /** Text alternative for role="img" (plan §7). */
  summary?: string;
}) {
  const palette = useChartPalette();
  const reducedMotion = usePrefersReducedMotion();
  const rawId = useId();
  // useId can contain characters that are awkward inside url(#…); keep the
  // gradient reference boring and collision-free (one instance per page).
  const gradientId = `throughput-fill-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const ticks = useMemo(
    () => sampleTickValues(data.map((entry) => entry.week_start), 6),
    [data],
  );
  const lastIndex = data.length - 1;

  return (
    <div role={summary ? "img" : undefined} aria-label={summary} className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={palette.accent} stopOpacity={0.14} />
              <stop offset="100%" stopColor={palette.accent} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--line)" strokeDasharray="2 4" vertical={false} />
          <XAxis
            dataKey="week_start"
            ticks={ticks}
            interval={0}
            tickFormatter={shortWeekLabel}
            {...chartAxis}
          />
          <YAxis allowDecimals={false} width={32} {...chartAxis} />
          <Tooltip
            cursor={{ stroke: palette.line, strokeWidth: 1 }}
            content={
              <ChartTooltip
                labelFormatter={(label) => `Week of ${shortWeekLabel(String(label))}`}
                valueFormatter={(value) => `${value} tasks`}
              />
            }
          />
          <Area
            type="monotone"
            dataKey="count"
            name="Completed"
            stroke={palette.accent}
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            isAnimationActive={!reducedMotion}
            animationDuration={CHART_ANIMATION_MS}
            dot={(props) =>
              // Last-point dot only (plan §7): a quiet marker for "now".
              props.index === lastIndex ? (
                <circle
                  cx={props.cx}
                  cy={props.cy}
                  r={3}
                  fill={palette.accent}
                  stroke="var(--surface)"
                  strokeWidth={1.5}
                />
              ) : null
            }
            activeDot={{ r: 3.5, fill: palette.accent, stroke: "var(--surface)", strokeWidth: 1.5 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}