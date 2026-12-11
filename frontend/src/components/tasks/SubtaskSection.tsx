import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/Modal";
import { InlineError, Skeleton } from "@/components/ui/States";
import { Icon } from "@/components/ui/Icon";
import {
  useCreateSubtask,
  useDeleteSubtask,
  useSubtasks,
  useUpdateSubtask,
} from "@/hooks/useSubtasks";
import { ApiError } from "@/services/api";
import { cn } from "@/utils/cn";

/**
 * Subtask checklist for the task detail page (Batch 6 §1): checkbox rows with
 * done/total progress, an inline "Add subtask" input, and per-row delete.
 * Write controls are hidden for viewers (`canEdit`); the list itself is read
 * for everyone who can see the task.
 */
export function SubtaskSection({
  taskId,
  canEdit,
}: {
  taskId: number;
  canEdit: boolean;
}) {
  const subtasksQuery = useSubtasks(taskId);
  const create = useCreateSubtask(taskId);
  const update = useUpdateSubtask(taskId);
  const remove = useDeleteSubtask(taskId);
  const [draft, setDraft] = useState("");
  // Per-row pending flags so one in-flight toggle never freezes the whole
  // checklist (audit-3 F7, mirroring the members table), and a confirm step
  // for the irreversible delete (both sibling sections confirm first).
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);

  const subtasks = subtasksQuery.data ?? [];
  const doneCount = subtasks.filter((subtask) => subtask.done).length;

  const submitDraft = (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || create.isPending) return;
    create.mutate(trimmed, { onSuccess: () => setDraft("") });
  };

  return (
    <section>
      <header className="flex items-center gap-2">
        <h2 className="text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
          Subtasks
        </h2>
        {/* audit-8 a11y P3-8: aria-label on a generic span is ignored; the
            visible text is the accessible name. */}
        {subtasksQuery.data !== undefined && subtasks.length > 0 && (
          <span className="num font-mono text-micro text-ink-3">
            {doneCount}/{subtasks.length} done
          </span>
        )}
      </header>

      <div className="mt-1">
        {subtasksQuery.isLoading && (
          <div className="space-y-2 py-1" role="status">
            {/* audit-8 a11y P3-8: a status live region actually announces
                the loading state (aria-label on a div does not). */}
            <span className="sr-only">Loading subtasks</span>
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-6 w-1/2" />
          </div>
        )}

        {subtasksQuery.isError && (
          <InlineError
            title="Subtasks could not be loaded"
            message={
              subtasksQuery.error instanceof ApiError
                ? subtasksQuery.error.message
                : undefined
            }
            onRetry={() => void subtasksQuery.refetch()}
            retrying={subtasksQuery.isFetching}
          />
        )}

        {subtasksQuery.data !== undefined && subtasks.length === 0 && (
          <p className="py-1 text-ui text-ink-3">No subtasks yet.</p>
        )}

        {subtasks.length > 0 && (
          <ul className="divide-y divide-line">
            {subtasks.map((subtask) => (
              <li key={subtask.id} className="flex items-center gap-2.5 py-1.5">
                <input
                  type="checkbox"
                  aria-label={`${subtask.done ? "Mark unfinished" : "Mark done"}: ${subtask.title}`}
                  checked={subtask.done}
                  disabled={!canEdit || togglingId === subtask.id}
                  onChange={() => {
                    setTogglingId(subtask.id);
                    update.mutate(
                      { subtaskId: subtask.id, done: !subtask.done },
                      { onSettled: () => setTogglingId(null) },
                    );
                  }}
                  className="h-4 w-4 shrink-0 cursor-pointer rounded-sm border-line-strong accent-accent disabled:cursor-not-allowed"
                />
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-ui",
                    subtask.done ? "text-ink-3 line-through" : "text-ink-1",
                  )}
                >
                  {subtask.title}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    aria-label={`Delete subtask: ${subtask.title}`}
                    disabled={pendingDeleteId !== null}
                    onClick={() => setConfirmDeleteId(subtask.id)}
                    className="btn btn-ghost h-7 w-7 shrink-0 p-0 text-ink-3 hover:text-danger-text"
                  >
                    <Icon icon={Trash2} className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canEdit && (
          <form onSubmit={submitDraft} className="mt-2 flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Add subtask…"
              aria-label="Add subtask"
              maxLength={255}
              className="h-8 min-w-0 flex-1 rounded-md border border-line-strong bg-surface-2 px-2.5 text-ui text-ink-1 outline-none transition-colors placeholder:text-ink-3 focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/25"
            />
            <button
              type="submit"
              disabled={!draft.trim() || create.isPending}
              className="btn btn-secondary h-8 px-2.5"
            >
              <Icon icon={Plus} className="h-4 w-4" />
              {create.isPending ? "Adding…" : "Add"}
            </button>
          </form>
        )}
      </div>

      <ConfirmDialog
        open={confirmDeleteId !== null}
        title="Delete this subtask?"
        description="The checklist item is removed for everyone."
        confirmLabel="Delete subtask"
        busy={pendingDeleteId !== null}
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId === null) return;
          const id = confirmDeleteId;
          setPendingDeleteId(id);
          remove.mutate(id, {
            onSettled: () => {
              setPendingDeleteId(null);
              setConfirmDeleteId(null);
            },
          });
        }}
      />
    </section>
  );
}