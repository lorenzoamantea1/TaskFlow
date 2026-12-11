import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatPercent,
  formatRelative,
  isOverdueDate,
  todayIso,
} from "@/utils/dates";

describe("formatPercent", () => {
  // The API returns 0..1 fractions (API_CONTRACT.md: "overdue_percentage":
  // 0.08). formatPercent is the single place that turns them into "8%" —
  // callers must pass the raw fraction, never a pre-divided value.
  it("renders 0..1 fractions as percentages", () => {
    expect(formatPercent(0.08)).toBe("8%");
    expect(formatPercent(0.42)).toBe("42%");
    expect(formatPercent(1)).toBe("100%");
    expect(formatPercent(0)).toBe("0%");
  });
  it("rounds to whole percent", () => {
    expect(formatPercent(0.333)).toBe("33%");
    expect(formatPercent(2 / 3)).toBe("67%");
  });
  it("handles missing values", () => {
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent(undefined)).toBe("—");
  });
});

describe("todayIso — UTC day reference (audit-8 P2-1)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("returns the UTC calendar day even when the browser-local day differs", () => {
    vi.useFakeTimers();
    vi.stubEnv("TZ", "Europe/Rome");
    // 2026-12-11T23:30:00Z is already 2026-12-12T00:30 in Rome (UTC+1):
    // the local day has rolled over, the UTC day has not. The server's
    // overdue filter / analytics / scan all use the UTC day, so the client
    // must too.
    vi.setSystemTime(new Date("2026-12-11T23:30:00Z"));
    expect(todayIso()).toBe("2026-12-11");
  });

  it("keeps overdue semantics on the UTC day", () => {
    vi.useFakeTimers();
    vi.stubEnv("TZ", "Europe/Rome");
    vi.setSystemTime(new Date("2026-12-11T23:30:00Z"));
    // Due "today" (UTC) is not yet overdue; yesterday is.
    expect(isOverdueDate("2026-12-11")).toBe(false);
    expect(isOverdueDate("2026-12-10")).toBe(true);
    expect(isOverdueDate("2026-12-12")).toBe(false);
    expect(isOverdueDate("2026-12-10", "completed")).toBe(false);
  });
});

describe("formatRelative (audit-8 P3-4)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders past stamps with 'ago' and future stamps with 'in …'", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
    expect(formatRelative("2026-01-01T09:00:00Z")).toBe("3 hours ago");
    expect(formatRelative("2026-01-01T15:00:00Z")).toBe("in 3 hours");
  });
});