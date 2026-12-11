"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * The trailing debounce of a fast-changing value (search inputs): the raw
 * value drives the input on every keystroke, the returned value only settles
 * `delayMs` after the last change. Replaces the hand-rolled ref+setTimeout
 * trio that ProjectsView / BoardView / SearchView each carried.
 *
 * Returns `[debounced, flush]`: `flush()` commits the CURRENT raw value
 * immediately instead of waiting out the delay — for controls that clear the
 * input and expect the filtered result to follow in the same tick (the
 * "Clear filters" buttons). The effect closure re-captures `value` on every
 * change, so both the timer and a flush always read the latest keystroke.
 */
export function useDebouncedValue<T>(
  value: T,
  delayMs = 300,
): [debounced: T, flush: () => void] {
  const [debounced, setDebounced] = useState(value);
  const [flushToken, setFlushToken] = useState(0);

  useEffect(() => {
    if (flushToken > 0) {
      // An explicit flush: commit now, skip the delay.
      setDebounced(value);
      return;
    }
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs, flushToken]);

  const flush = useCallback(() => setFlushToken((token) => token + 1), []);
  return [debounced, flush];
}