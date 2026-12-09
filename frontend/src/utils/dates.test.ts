import { describe, expect, it } from "vitest";
import { formatPercent } from "@/utils/dates";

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