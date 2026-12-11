import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDebouncedValue } from "./useDebouncedValue";

/**
 * The debounce hook replaced three hand-rolled ref+setTimeout blocks; these
 * pin the two behaviours the call sites rely on: trailing settle and the
 * imperative flush used by the "Clear filters" buttons.
 */
describe("useDebouncedValue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup() {
    return renderHook(({ value }: { value: string }) => useDebouncedValue(value), {
      initialProps: { value: "a" },
    });
  }

  it("settles to the latest value only after the delay", () => {
    const { result, rerender } = setup();
    expect(result.current[0]).toBe("a");

    rerender({ value: "ab" });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(result.current[0]).toBe("a");

    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(result.current[0]).toBe("ab");
  });

  it("flush commits the current value immediately", () => {
    const { result, rerender } = setup();

    rerender({ value: "abc" });
    act(() => {
      result.current[1]();
    });
    act(() => {
      vi.advanceTimersByTime(1);  // flush commits on the next tick
    });
    expect(result.current[0]).toBe("abc");
  });

  it("re-enables the debounce after a flush", () => {
    // audit-4 F-P2-1: the flush token used to stay set, so every keystroke
    // after the first "Clear" committed with a 0 ms delay.
    const { result, rerender } = setup();

    act(() => {
      result.current[1]();  // flush with the initial value
    });
    act(() => {
      vi.advanceTimersByTime(1);
    });

    rerender({ value: "typed" });
    act(() => {
      vi.advanceTimersByTime(200);  // still inside the 300 ms window
    });
    expect(result.current[0]).toBe("a");

    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(result.current[0]).toBe("typed");
  });
});