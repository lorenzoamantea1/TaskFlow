"use client";

import { useEffect, useState } from "react";
import { useSettingsStore } from "@/stores/settings";
import type { Priority, TaskStatus } from "@/types/api";

/*
 * Chart palette + shared chart props (plan §7).
 *
 * Two consumption paths, one token source (utils/labels.ts):
 *   - DOM/CSS consumers (legend dots, tooltip swatches, bar lists) use the
 *     `var(--…)` strings directly — CSS resolves them and the theme flips
 *     for free.
 *   - SVG consumers (Recharts paints fills/strokes/gradient stops) get
 *     resolved colors from `useChartPalette()`, which reads the semantic
 *     tokens via getComputedStyle at render and re-resolves when the theme
 *     flips (user preference via the settings store, or the OS preference
 *     while set to `system`).
 */

export interface ChartPalette {
  status: Record<TaskStatus, string>;
  priority: Record<Priority, string>;
  /** Primary series hue (accent family). */
  accent: string;
  /** Card surface — donut segment borders. */
  surface: string;
  /** Hairline — gridlines, tooltip cursors. */
  line: string;
  /** Muted ink — quiet annotations. */
  ink3: string;
  /** Danger annotation hue. */
  danger: string;
}

/**
 * Light-theme values (plan §2.1 chart palette). Used as the first-paint
 * default and as the fallback whenever a token cannot be read (non-DOM
 * environments), so charts are never colorless.
 */
const LIGHT_FALLBACK: ChartPalette = {
  status: {
    backlog: "#7a8087",
    todo: "#6e93b8",
    in_progress: "#3e6b94",
    in_review: "#d97706",
    completed: "#059669",
  },
  priority: {
    low: "#8d949b",
    medium: "#6e93b8",
    high: "#d97706",
    urgent: "#dc2626",
  },
  accent: "#3e6b94",
  surface: "#ffffff",
  line: "#e4e4df",
  ink3: "#64696f",
  danger: "#dc2626",
};

function readToken(styles: CSSStyleDeclaration, token: string, fallback: string): string {
  const value = styles.getPropertyValue(token).trim();
  return value.length > 0 ? value : fallback;
}

function readChartPalette(): ChartPalette {
  if (typeof window === "undefined") return LIGHT_FALLBACK;
  const styles = getComputedStyle(document.documentElement);
  const light = LIGHT_FALLBACK;
  return {
    status: {
      backlog: readToken(styles, "--status-backlog-dot", light.status.backlog),
      todo: readToken(styles, "--status-todo-dot", light.status.todo),
      in_progress: readToken(styles, "--status-in-progress-dot", light.status.in_progress),
      in_review: readToken(styles, "--status-in-review-dot", light.status.in_review),
      completed: readToken(styles, "--status-completed-dot", light.status.completed),
    },
    priority: {
      low: readToken(styles, "--prio-low-dot", light.priority.low),
      medium: readToken(styles, "--prio-medium-dot", light.priority.medium),
      high: readToken(styles, "--prio-high-dot", light.priority.high),
      urgent: readToken(styles, "--prio-urgent-dot", light.priority.urgent),
    },
    accent: readToken(styles, "--accent", light.accent),
    surface: readToken(styles, "--surface", light.surface),
    line: readToken(styles, "--line", light.line),
    ink3: readToken(styles, "--ink-3", light.ink3),
    danger: readToken(styles, "--danger", light.danger),
  };
}

/**
 * Resolved chart palette for SVG consumers (plan §7). Re-resolves on theme
 * change: the settings store covers the user's Light/Dark/System switch and
 * a matchMedia listener covers OS flips while the preference is `system`.
 */
export function useChartPalette(): ChartPalette {
  const theme = useSettingsStore((state) => state.theme);
  const [palette, setPalette] = useState<ChartPalette>(readChartPalette);

  useEffect(() => {
    const resync = () => setPalette(readChartPalette());
    resync();

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemChange = () => {
      if (useSettingsStore.getState().theme === "system") resync();
    };
    media.addEventListener("change", onSystemChange);
    return () => media.removeEventListener("change", onSystemChange);
  }, [theme]);

  return palette;
}

/**
 * Reduced-motion flag (plan §9.3): Recharts animates via its own JS engine,
 * which the global CSS kill switch does not reach — charts read this and
 * pass `isAnimationActive={!reducedMotion}` so entrance motion collapses.
 */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return reduced;
}

/**
 * Shared axis props (plan §7): no domain lines, no tick lines, quiet 11px
 * mono ticks in --ink-3 (the `data` type — counts, dates and axis ticks are
 * all monospaced, plan §2.3).
 */
export const chartAxis = {
  axisLine: false,
  tickLine: false,
  tick: { fontSize: 11, fill: "var(--ink-3)", fontFamily: "var(--font-mono)" },
} as const;

/** Motion budget (plan §9.7): chart entrances are ≤240ms. */
export const CHART_ANIMATION_MS = 240;

/**
 * Sparse time-axis ticks (plan §7): at most `max` labels, always including
 * the first and last — fed to `<XAxis ticks={…}>` so a 12-week series never
 * crowds the axis.
 */
export function sampleTickValues<T>(values: readonly T[], max: number): T[] {
  if (values.length <= max) return [...values];
  const step = (values.length - 1) / (max - 1);
  const sampled: T[] = [];
  for (let i = 0; i < max; i += 1) {
    sampled.push(values[Math.round(i * step)]);
  }
  return sampled;
}