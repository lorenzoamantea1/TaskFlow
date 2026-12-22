"use client";

import { useEffect, useId, useMemo, useState } from "react";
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
 * Y-axis ticks for a count axis starting at zero: the smallest step from
 * 1/2/5/10/… that keeps the interval count at or below four, so labels stay
 * sparse and the top tick equals the plot top (no clipped orphan label).
 */
function yTickValues(counts: number[]): number[] {
  const max = Math.max(...counts, 0);
  if (max <= 0) return [0, 1];
  for (const step of [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]) {
    const top = Math.ceil(max / step) * step;
    if (top / step <= 4) {
      return Array.from({ length: top / step + 1 }, (_, index) => index * step);
    }
  }
  return [0, max];
}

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

  // Tick budget follows the viewport: six mono labels collide under ~640px,
  // where four still space out. The chart only mounts client-side (dynamic
  // ssr:false), so the media-query effect never fights a server render.
  const [tickBudget, setTickBudget] = useState(6);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 640px)");
    const update = () => setTickBudget(media.matches ? 4 : 6);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const ticks = useMemo(
    () => sampleTickValues(data.map((entry) => entry.week_start), tickBudget),
    [data, tickBudget],
  );
  const lastIndex = data.length - 1;
  // Explicit y ticks: recharts' generated set extended past the data max
  // (a clipped extra label above the top gridline) and spaced oddly. One
  // rounded step, at most four intervals, top tick == plot top.
  const yTicks = useMemo(() => yTickValues(data.map((entry) => entry.count)), [data]);
  const yTop = yTicks[yTicks.length - 1];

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
            axisLine={chartAxis.axisLine}
            tickLine={chartAxis.tickLine}
            // Edge-anchored ticks: the first/last labels would otherwise be
            // centred on the plot edge and clipped by the container (the
            // negative left margin tightens the grid to the card padding).
            // Styling mirrors chartAxis.tick, which a plain spread can't
            // carry alongside a custom renderer.
            tick={(props) => {
              const { x, y, payload, index } = props as {
                x: number;
                y: number;
                payload: { value: string };
                index: number;
              };
              const anchor =
                index === 0 ? "start" : index === ticks.length - 1 ? "end" : "middle";
              return (
                <text
                  x={x}
                  y={y + 10}
                  textAnchor={anchor}
                  fontSize={11}
                  fill="var(--ink-3)"
                  fontFamily="var(--font-mono)"
                >
                  {shortWeekLabel(String(payload.value))}
                </text>
              );
            }}
          />
          <YAxis
            allowDecimals={false}
            width={32}
            domain={[0, yTop]}
            ticks={yTicks}
            {...chartAxis}
          />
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