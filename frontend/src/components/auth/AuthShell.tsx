import Link from "next/link";
import type { ReactNode } from "react";
import { KanbanSquare } from "lucide-react";
import { MockBoard } from "@/components/marketing/MockBoard";
import { Icon } from "@/components/ui/Icon";
import { APP_NAME } from "@/utils/cn";

/**
 * Auth suite shell (plan §4.2): from ≥900px a split composition — a quiet
 * brand panel on surface-2 carrying the mock-board artifact, and a borderless
 * form column on canvas. Below that the form stands alone with the logo
 * top-left. No card floating in a void, no gradient wash.
 */
export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="px-4 py-5 sm:px-6">
        <Link
          href="/"
          className="inline-flex items-center gap-2 font-semibold text-ink-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <span className="grid h-7 w-7 place-items-center rounded-md bg-ink-1 text-canvas">
            <Icon icon={KanbanSquare} className="h-4 w-4" />
          </span>
          {APP_NAME}
        </Link>
      </header>

      <main className="flex flex-1 flex-col min-[900px]:flex-row">
        <aside className="hidden min-[900px]:flex min-[900px]:w-[45%] flex-col justify-center gap-8 border-r border-line bg-surface-2 px-10 py-12">
          <p className="max-w-sm text-body text-ink-2">
            One workspace for projects, tasks and teams — so your week never
            loses its status.
          </p>
          <MockBoard className="max-w-md" />
        </aside>

        <div className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
          <div className="w-full max-w-[400px]">
            <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink-1">
              {title}
            </h1>
            {subtitle && <p className="mt-1 text-ui text-ink-3">{subtitle}</p>}
            <div className="mt-6">{children}</div>
          </div>
        </div>
      </main>
    </div>
  );
}