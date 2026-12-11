"use client";

import {
  createContext,
  useContext,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { cn } from "@/utils/cn";

/**
 * audit-8 a11y P2-6: Field publishes the ids of its error/hint paragraphs
 * (and the required flag) through context; Input/Textarea/Select below pick
 * them up and merge them into aria-describedby / aria-required. This fixes
 * every form in the app at once — SR users hear *why* a field is invalid,
 * not just that it is, and required state is announced.
 */
const FieldContext = createContext<{
  describedBy?: string;
  required?: boolean;
} | null>(null);

function useFieldA11y(own: { "aria-describedby"?: string }) {
  const field = useContext(FieldContext);
  const describedBy = [own["aria-describedby"], field?.describedBy]
    .filter(Boolean)
    .join(" ");
  return {
    "aria-describedby": describedBy || undefined,
    "aria-required": field?.required || undefined,
  };
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const errorId = useId();
  const hintId = useId();
  const describedBy = error ? errorId : hint ? hintId : undefined;
  return (
    <div className={className}>
      <label className="field-label" htmlFor={htmlFor}>
        {label}
        {required && (
          <span aria-hidden="true" className="ml-1 text-danger-text">
            *
          </span>
        )}
      </label>
      <FieldContext.Provider value={{ describedBy, required }}>
        {children}
      </FieldContext.Provider>
      {hint && !error && (
        <p id={hintId} className="mt-1 text-caption text-ink-3">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const INVALID = "border-danger focus:border-danger focus:ring-danger/25";

export function Input({
  className,
  invalid,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return (
    <input
      {...props}
      {...useFieldA11y(props)}
      aria-invalid={invalid || undefined}
      className={cn("field-input", invalid && INVALID, className)}
    />
  );
}

export function Textarea({
  className,
  invalid,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return (
    <textarea
      {...props}
      {...useFieldA11y(props)}
      aria-invalid={invalid || undefined}
      className={cn("field-input min-h-24 resize-y", invalid && INVALID, className)}
    />
  );
}

export function Select({
  className,
  invalid,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <select
      {...props}
      {...useFieldA11y(props)}
      aria-invalid={invalid || undefined}
      className={cn("field-input select-chevron appearance-none pr-8", invalid && INVALID, className)}
    >
      {children}
    </select>
  );
}