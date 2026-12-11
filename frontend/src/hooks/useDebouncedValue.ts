"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * The trailing debounce of a fast-changing value (search inputs): the raw
 * value drives the input on every keystroke, the returned value only settles
 * `delayMs` after the last change. Replaces the hand-rolled ref+setTimeout
 * trio that ProjectsView / BoardView / SearchView each carried.
 *
 * Returns `[debounced, flush, reset]`: `flush()` commits the CURRENT raw
 * value immediately instead of waiting out the delay; `reset(next)` commits
 * `next` immediately and is the pair for controls that clear BOTH the input
 * and the derived state (search "Clear filters": without it the pending
 * debounce resurrects the cleared query — audit-6 F1; call it alongside
 * setting the raw value to `next`). The effect closure re-captures `value`
 * on every change, so the timer, a flush and a reset always read the latest
 * keystroke.
 */
export function useDebouncedValue<T>(
  value: T,
  delayMs = 300,
): [debounced: T, flush: () => void, reset: (next: T) => void] {
  const [debounced, setDebounced] = useState(value);
  const [flushToken, setFlushToken] = useState(0);

  useEffect(() => {
    // An explicit flush commits on the next tick (0 ms) instead of
    // synchronously: the react-hooks lint rule bans setState in the effect
    // body, and a zero-delay timer is imperceptible in practice.
    const isFlush = flushToken > 0;
    const timer = window.setTimeout(
      () => {
        setDebounced(value);
        // Consume the one-shot flush (audit-4 F-P2-1): leaving the token
        // set would route every later keystroke through the 0 ms path —
        // "Clear" used to disable the debounce for the component's lifetime.
        if (isFlush) setFlushToken(0);
      },
      isFlush ? 0 : delayMs,
    );
    return () => window.clearTimeout(timer);
  }, [value, delayMs, flushToken]);

  const flush = useCallback(() => setFlushToken((token) => token + 1), []);
  const reset = useCallback((next: T) => {
    // Consume any pending flush and commit `next` right now. Pair with
    // setting the raw value to `next` so the effect's next timer is a
    // no-op commit of the same value (audit-6 F1).
    setFlushToken(0);
    setDebounced(next);
  }, []);
  return [debounced, flush, reset];
}