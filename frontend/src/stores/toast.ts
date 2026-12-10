/** Minimal toast store — no external dependency. */
import { create } from "zustand";

export type ToastVariant = "success" | "error" | "info";

/** Optional trailing action rendered as a button inside the toast (Batch 6 §5). */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface Toast {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
  action?: ToastAction;
}

interface ToastState {
  toasts: Toast[];
  push: (toast: Omit<Toast, "id">) => string;
  dismiss: (id: string) => void;
  clear: () => void;
}

let counter = 0;
const nextId = () => {
  counter += 1;
  return `toast-${counter}`;
};

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (toast) => {
    const id = nextId();
    set({ toasts: [...get().toasts, { ...toast, id }] });
    return id;
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  clear: () => set({ toasts: [] }),
}));

export const toast = {
  success: (title: string, description?: string, action?: ToastAction) =>
    useToastStore.getState().push({ title, description, variant: "success", action }),
  error: (title: string, description?: string, action?: ToastAction) =>
    useToastStore.getState().push({ title, description, variant: "error", action }),
  info: (title: string, description?: string, action?: ToastAction) =>
    useToastStore.getState().push({ title, description, variant: "info", action }),
};