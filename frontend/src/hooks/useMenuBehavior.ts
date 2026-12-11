"use client";

import { useEffect, type RefObject } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

const ROVING_KEYS = ["ArrowDown", "ArrowUp", "Home", "End"];

/**
 * Outside-pointerdown and Escape dismissal for dropdown surfaces, with an
 * optional focus restore to a trigger ref on Escape (ARIA menu pattern).
 * Shared by the kebab Menu, the Topbar account menu and the notifications
 * popover, which each carried a copy of this effect (audit D9).
 */
export function useMenuDismiss(
  containerRef: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void,
  restoreFocusRef?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      onClose();
      restoreFocusRef?.current?.focus();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [containerRef, open, onClose, restoreFocusRef]);
}

/** Land on the first enabled menuitem when a menu opens (ARIA menu pattern). */
export function useMenuAutoFocus(
  containerRef: RefObject<HTMLElement | null>,
  open: boolean,
): void {
  useEffect(() => {
    if (!open) return;
    containerRef.current
      ?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')
      ?.focus();
  }, [containerRef, open]);
}

/**
 * Roving ArrowUp/Down/Home/End focus across the enabled menuitems inside
 * `containerRef` (plan §9.5 / IMPROVEMENT_PLAN §5.5d). Attach the returned
 * handler to the menu container's onKeyDown.
 */
export function menuRovingKeyDown(
  event: ReactKeyboardEvent<HTMLElement>,
  containerRef: RefObject<HTMLElement | null>,
): void {
  if (!ROVING_KEYS.includes(event.key)) return;
  const items = Array.from(
    containerRef.current?.querySelectorAll<HTMLElement>(
      '[role="menuitem"]:not([disabled])',
    ) ?? [],
  );
  if (items.length === 0) return;
  event.preventDefault();
  const current = items.indexOf(document.activeElement as HTMLElement);
  let next = current;
  if (event.key === "ArrowDown") next = (current + 1) % items.length;
  if (event.key === "ArrowUp") next = (current - 1 + items.length) % items.length;
  if (event.key === "Home") next = 0;
  if (event.key === "End") next = items.length - 1;
  items[next]?.focus();
}