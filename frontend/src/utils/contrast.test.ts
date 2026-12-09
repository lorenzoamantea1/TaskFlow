import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Design-token contrast guard (plan §9): the semantic palette in
 * globals.css is the single source for text/tint/dot pairs. This test parses
 * the raw values and re-verifies every pair with the WCAG 2.x luminance
 * formula, so a future token tweak that drops a pair below AA (text) or
 * below 3:1 (non-text dots) fails the suite instead of shipping.
 */

// jsdom's import.meta.url is not a file: URL, so resolve from the vitest root.
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

function block(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`));
  if (!match) throw new Error(`globals.css: block "${selector}" not found`);
  return match[1];
}

function tokens(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([a-z0-9_-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    out[m[1]] = m[2].toLowerCase();
  }
  return out;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = [r, g, b].map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Token names in globals.css use hyphens where the API enum uses underscores.
const STATUSES = ["backlog", "todo", "in-progress", "in-review", "completed"] as const;
const PRIOS = ["low", "medium", "high", "urgent"] as const;

describe("design token contrast (plan §2.1)", () => {
  for (const scheme of [":root", ".dark"] as const) {
    const t = tokens(block(scheme));

    it(`${scheme} defines the full semantic palette`, () => {
      for (const key of [
        "canvas", "surface", "surface-2", "surface-3",
        "ink-1", "ink-2", "ink-3", "line", "line-strong",
        "accent", "accent-strong", "accent-soft", "on-accent",
        "danger-text", "danger", "success-text",
      ]) {
        expect(t[key], `${scheme} missing --${key}`).toBeDefined();
      }
      for (const s of STATUSES) {
        for (const part of ["text", "tint", "dot"]) {
          expect(t[`status-${s}-${part}`], `${scheme} missing status-${s}-${part}`).toBeDefined();
        }
      }
      for (const p of PRIOS) {
        for (const part of ["text", "tint", "dot"]) {
          expect(t[`prio-${p}-${part}`], `${scheme} missing prio-${p}-${part}`).toBeDefined();
        }
      }
    });

    it(`${scheme}: text pairs meet WCAG AA (4.5:1)`, () => {
      const textPairs: [string, string, string][] = [
        ["ink-1", "surface", "primary text on surface"],
        ["ink-1", "canvas", "primary text on canvas"],
        ["ink-2", "surface", "secondary text on surface"],
        ["ink-2", "canvas", "secondary text on canvas"],
        ["ink-3", "surface", "muted text on surface"],
        ["ink-3", "canvas", "muted text on canvas"],
        ["on-accent", "accent", "text on accent fill"],
        ["accent-strong", "surface", "link text on surface"],
        ["danger-text", "surface", "destructive text on surface"],
        ["success-text", "surface", "positive text on surface"],
        ...STATUSES.flatMap((s) => [
          [`status-${s}-text`, `status-${s}-tint`, `${s} badge`] as [string, string, string],
        ]),
        ...PRIOS.flatMap((p) => [
          [`prio-${p}-text`, `prio-${p}-tint`, `${p} priority badge`] as [string, string, string],
        ]),
      ];
      for (const [fg, bg, label] of textPairs) {
        const r = ratio(t[fg], t[bg]);
        expect(r, `${scheme}: ${label} (${t[fg]} on ${t[bg]}) = ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${scheme}: status/priority dots meet 3:1 against surface`, () => {
      for (const key of [
        ...STATUSES.map((s) => `status-${s}-dot`),
        ...PRIOS.map((p) => `prio-${p}-dot`),
      ]) {
        const r = ratio(t[key], t.surface);
        expect(r, `${scheme}: dot ${key} (${t[key]} on surface) = ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
      }
    });
  }
});