"use client";

import { useEffect } from "react";
import { CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { useToastStore, type Toast } from "@/stores/toast";
import { cn } from "@/utils/cn";

const ICONS = {
  success: <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-hidden="true" />,
  error: <TriangleAlert className="h-5 w-5 text-red-500" aria-hidden="true" />,
  info: <Info className="h-5 w-5 text-accent" aria-hidden="true" />,
};

function ToastRow({ toast }: { toast: Toast }) {
  // Look dismiss up from the store instead of receiving a fresh closure per
  // render: the zustand action identity is stable, so the auto-dismiss timer
  // below is NOT restarted when unrelated toasts appear or the tree re-renders.
  const dismiss = useToastStore((state) => state.dismiss);

  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), toast.variant === "error" ? 7000 : 4500);
    return () => clearTimeout(timer);
  }, [dismiss, toast.id, toast.variant]);

  return (
    <div
      role="status"
      className={cn(
        "animate-toast-in pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border bg-surface p-4 shadow-e2",
        toast.variant === "error"
          ? "border-red-200 dark:border-red-900"
          : "border-line",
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
