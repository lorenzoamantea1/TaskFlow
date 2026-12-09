"use client";

import {
  useEffect,
  useId,
  useRef,
  type RefObject,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { cn } from "@/utils/cn";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

/**
 * Shared dialog keyboard/focus behaviour: Escape closes, Tab cycles within
 * the panel (focus trap), initial focus is applied on open and restored on
 * close. `getInitialFocus` picks the landing element (form field for forms,
 * Cancel for confirm dialogs); it falls back to the first form field, then
 * the first focusable element in the panel.
 */
function useDialogA11y({
  open,
  panelRef,
  onClose,
  getInitialFocus,
}: {
  open: boolean;
  panelRef: RefObject<HTMLDivElement | null>;
  onClose: () => void;
  getInitialFocus?: () => HTMLElement | null;
}) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  const getInitialFocusRef = useRef(getInitialFocus);
  useEffect(() => {
    getInitialFocusRef.current = getInitialFocus;
  }, [getInitialFocus]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      const inside = active instanceof HTMLElement && panel.contains(active);
      if (event.shiftKey) {
        if (!inside || active === first) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    const previousFocus = document.activeElement as HTMLElement | null;
    // Prefer the element chosen by the caller; otherwise the first form field
    // (the header's close (X) button must not capture initial focus in forms).
    const fallback =
      panelRef.current?.querySelector<HTMLElement>(
        "input:not([type='checkbox']):not([type='radio']):not([type='hidden']), textarea, select",
      ) ?? panelRef.current?.querySelector<HTMLElement>("button, [href]");
    (getInitialFocusRef.current?.() ?? fallback)?.focus();

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus?.();
    };
    // `open` (plus the stable panel ref) only: focusing must NOT re-run while
    // the user types (the caller's `onClose` prop identity changes on every
    // re-render; stealing focus back to the first field would break typing in
    // every other field). The trap queries the DOM on each keypress, so it
    // stays correct without re-runs.
  }, [open, panelRef]);
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const descriptionId = useId();
  useDialogA11y({ open, panelRef, onClose });

  if (!open) return null;

  const widths = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-3xl" };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-6">
      <button
        type="button"
        aria-label="Close dialog"
        onClick={onClose}
        className="animate-overlay-fade fixed inset-0 cursor-default bg-slate-900/50 backdrop-blur-sm"
        tabIndex={-1}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-describedby={description ? descriptionId : undefined}
        className={cn(
          "animate-dialog-in relative z-10 my-8 w-full rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900",
          widths[size],
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {title}
            </h2>
            {description && (
              <p
                id={descriptionId}
                className="mt-1 text-sm text-slate-500 dark:text-slate-400"
              >
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="btn btn-ghost -mr-2 -mt-1 px-2 py-1"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="space-y-4 p-5">
          {children}
          {footer && (
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  onConfirm,
  onCancel,
  busy = false,
  danger = true,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  danger?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const descriptionId = useId();

  useDialogA11y({
    open,
    panelRef,
    onClose: onCancel,
    // Land on Cancel, never on the destructive action.
    getInitialFocus: () => cancelRef.current,
  });

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Cancel"
        onClick={onCancel}
        className="animate-overlay-fade fixed inset-0 cursor-default bg-slate-900/50 backdrop-blur-sm"
        tabIndex={-1}
      />
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        aria-describedby={description ? descriptionId : undefined}
        className="animate-dialog-in relative z-10 w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
      >
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          {title}
        </h2>
        {description && (
          <p
            id={descriptionId}
            className="mt-2 text-sm text-slate-500 dark:text-slate-400"
          >
            {description}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="btn btn-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            // Solid red is reserved for a confirm dialog's final action
            // (plan §5.1); other destructive actions use btn-danger.
            className={cn("btn", danger ? "btn-danger-solid" : "btn-primary")}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}