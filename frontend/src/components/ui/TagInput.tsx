"use client";

import { useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/Field";

/** Backend cap: `tags: list[str] | None = Field(max_length=50)`
 *  (audit-4 B-P2-1) — refuse beyond it instead of letting the save 422
 *  with an opaque "Request failed" (audit-6 F4). */
const MAX_TAGS = 50;

export function TagInput({
  value,
  onChange,
  suggestions = [],
  id,
  placeholder = "Add a tag and press Enter",
  ariaLabel,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions?: string[];
  id: string;
  placeholder?: string;
  /** audit-8 a11y P3-12: call sites without a visible <label> (e.g. the
   *  task detail inline editor) pass this so the input has an accessible
   *  name beyond the placeholder. */
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState("");

  const atCap = value.length >= MAX_TAGS;

  const addTag = (raw: string) => {
    const tag = raw.trim().toLowerCase().replace(/^#/, "");
    if (!tag || atCap) return;
    if (value.some((item) => item.toLowerCase() === tag)) {
      setDraft("");
      return;
    }
    onChange([...value, tag]);
    setDraft("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTag(draft);
    } else if (event.key === "Backspace" && !draft && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  const unusedSuggestions = suggestions
    .filter((tag) => !value.some((item) => item.toLowerCase() === tag.toLowerCase()))
    .slice(0, 6);

  return (
    <div className="space-y-2">
      <Input
        id={id}
        aria-label={ariaLabel}
        value={draft}
        placeholder={placeholder}
        disabled={atCap}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => addTag(draft)}
      />
      {atCap && (
        <p className="text-xs text-ink-3">
          Tag limit ({MAX_TAGS}) reached — remove a tag to add another.
        </p>
      )}
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-2 py-0.5 text-xs font-medium text-ink-2"
            >
              #{tag}
              <button
                type="button"
                aria-label={`Remove tag ${tag}`}
                onClick={() => onChange(value.filter((item) => item !== tag))}
                className="text-ink-3 hover:text-danger-text"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
      {!atCap && unusedSuggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
          <span>Recent:</span>
          {unusedSuggestions.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => addTag(tag)}
              className="rounded-md border border-dashed border-line-strong px-1.5 py-0.5 text-ink-3 hover:border-accent hover:text-accent-strong"
            >
              #{tag}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
