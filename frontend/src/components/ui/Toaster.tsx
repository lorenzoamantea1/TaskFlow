"use client";

import { useEffect } from "react";
import { CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { useToastStore, type Toast } from "@/stores/toast";
import { cn } from "@/utils/cn";

const ICONS = {
  success: <CheckCircle2 className="h-5 w-5 text-success-text" aria-hidden="true" />,
  error: <TriangleAlert className="h-5 w-5 text-danger-text" aria-hidden="true" />,
  info: <Info className="h-5 w-5 text-accent" aria-hidden="true" />,
};

function ToastRow({ toast }: { toast: Toast }) {
  // Look dismiss up from the store instead of receiving a fresh closure per
  // render: the zustand action identity is stable, so the auto-dismiss timer
  // below is NOT restarted when unrelated toasts appear or the tree re-renders.
  const dismiss = useToastStore((state) => state.dismiss);

  useEffect(() => {
    // Toasts with an action (e.g. kanban move Undo, Batch 6 §5) linger longer:
    // the user needs a beat to notice and click the button.
    const lifetime =
      toast.variant === "error" ? 7000 : toast.action ? 7000 : 4500;
    const timer = setTimeout(() => dismiss(toast.id), lifetime);
    return () => clearTimeout(timer);
  }, [dismiss, toast.id, toast.variant, toast.action]);

  return (
    <div
      // audit-8 a11y P3-1: errors interrupt (alert); everything else waits
      // for a pause in speech (status).
      role={toast.variant === "error" ? "alert" : "status"}
      className={cn(
        "animate-toast-in pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border bg-surface p-4 shadow-e2",
        toast.variant === "error" ? "border-danger/40" : "border-line",
      )}
    >
      {ICONS[toast.variant]}
      <div className="min-w-0 flex-1">
        <p className="text-ui font-semibold text-ink-1">
          {toast.title}
        </p>
        {toast.description && (
          <p className="mt-0.5 text-caption text-ink-3">
            {toast.description}
          </p>
        )}
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              toast.action?.onClick();
              dismiss(toast.id);
            }}
            className="mt-1.5 text-caption font-medium text-accent-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => dismiss(toast.id)}
        aria-label="Dismiss notification"
        className="btn btn-ghost px-1.5 py-1"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export function Toaster() {
  const toasts = useToastStore((state) => state.toasts);

  return (
    // §5.5 a11y: NO aria-live here on purpose. Each ToastRow is a
    // role="status" region (itself an implicit polite live region); a live
    // region on the wrapper as well makes every insertion announce twice.
    // One live region per toast — the row — is the single-announcement fix.
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-full flex-col items-end gap-2 p-4">
      {toasts.map((item) => (
        <ToastRow key={item.id} toast={item} />
      ))}
    </div>
  );
}
