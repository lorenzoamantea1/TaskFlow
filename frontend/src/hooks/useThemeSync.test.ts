import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useThemeSync } from "./useThemeSync";
import { useSettingsStore } from "@/stores/settings";

function stubMatchMedia(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

beforeEach(() => {
  document.documentElement.classList.remove("dark");
});

afterEach(() => {
  document.documentElement.classList.remove("dark");
  useSettingsStore.setState({ theme: "system", projectsView: "grid" });
});

describe("useThemeSync", () => {
  it("applies the dark class for an explicit dark preference", () => {
    stubMatchMedia(false);
    useSettingsStore.setState({ theme: "dark" });
    renderHook(() => useThemeSync());
    expect(document.documentElement).toHaveClass("dark");
  });

  it("removes the dark class for an explicit light preference", () => {
    stubMatchMedia(true);
    useSettingsStore.setState({ theme: "light" });
    renderHook(() => useThemeSync());
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("follows the OS scheme while the preference is system", () => {
    stubMatchMedia(true);
    useSettingsStore.setState({ theme: "system" });
    renderHook(() => useThemeSync());
    expect(document.documentElement).toHaveClass("dark");

    stubMatchMedia(false);
    useSettingsStore.setState({ theme: "system" });
    renderHook(() => useThemeSync());
    expect(document.documentElement).not.toHaveClass("dark");
  });
});