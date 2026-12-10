"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/stores/toast";

/**
 * Monospace snippet with a copy-to-clipboard affordance (the MCP page is
 * mostly things users paste into their own client configs). Success flips
 * the icon to a check for a moment and confirms via toast; a blocked
 * clipboard (permissions / non-secure context) surfaces an error toast
 * instead of failing silently.
 */
export function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success("Copied to clipboard");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Copy failed", "The browser blocked clipboard access.");
    }
  }

  return (
    <div className="relative overflow-hidden rounded-lg border border-line-strong bg-surface-2">
      {label && (
        <div className="border-b border-line px-3 py-1.5 pr-10 text-micro font-medium uppercase tracking-[0.04em] text-ink-3">
          {label}
        </div>
      )}
      <button
        type="button"
        onClick={copy}
        aria-label={label ? `Copy ${label} to clipboard` : "Copy to clipboard"}
        className="btn btn-ghost absolute right-1.5 top-1.5 h-7 w-7 p-0"
      >
        <Icon icon={copied ? Check : Copy} className="h-3.5 w-3.5" />
      </button>
      <pre className="overflow-x-auto p-3 pr-10 font-mono text-caption leading-relaxed text-ink-1">
        {code}
      </pre>
    </div>
  );
}