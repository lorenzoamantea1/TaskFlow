import type { ReactNode } from "react";
import Link from "next/link";

const TOKEN_PATTERN = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((?:https?:\/\/|\/)[^)\s]+\))/g;

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let index = 0;
  for (const match of text.matchAll(TOKEN_PATTERN)) {
    const token = match[0];
    const start = match.index ?? 0;
    if (start > cursor) nodes.push(text.slice(cursor, start));
    if (token.startsWith("**")) {
      nodes.push(
        <strong key={`${keyPrefix}-${index}`}>{token.slice(2, -2)}</strong>,
      );
    } else if (token.startsWith("`")) {
      nodes.push(
        <code
          key={`${keyPrefix}-${index}`}
          className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.85em] text-slate-800 dark:bg-slate-800 dark:text-slate-200"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else {
      const label = token.slice(1, token.indexOf("]"));
      const href = token.slice(token.indexOf("(") + 1, -1);
      nodes.push(
        <Link
          key={`${keyPrefix}-${index}`}
          href={href}
          className="text-indigo-600 underline hover:text-indigo-500 dark:text-indigo-400"
        >
          {label}
        </Link>,
      );
    }
    cursor = start + token.length;
    index += 1;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

/**
 * Markdown-lite renderer (bold, inline code, links, bullets, paragraphs).
 * No raw HTML injection, so user content stays XSS-safe.
 */
export function RichText({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let listBuffer: string[] = [];

  const flushList = (key: string) => {
    if (listBuffer.length === 0) return;
    blocks.push(
      <ul key={key} className="my-2 list-disc space-y-1 pl-5">
        {listBuffer.map((item, index) => (
          <li key={`${key}-${index}`}>{renderInline(item, `${key}-${index}`)}</li>
        ))}
      </ul>,
    );
    listBuffer = [];
  };

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      listBuffer.push(trimmed.slice(2));
      return;
    }
    flushList(`list-${index}`);
    if (!trimmed) return;
    blocks.push(
      <p key={`p-${index}`} className="my-1.5 first:mt-0 last:mb-0">
        {renderInline(trimmed, `p-${index}`)}
      </p>,
    );
  });
  flushList("list-end");

  return <div className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">{blocks}</div>;
}
