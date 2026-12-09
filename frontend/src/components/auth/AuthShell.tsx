import Link from "next/link";
import type { ReactNode } from "react";
import { KanbanSquare } from "lucide-react";
import { APP_NAME } from "@/utils/cn";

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
    <div className="flex min-h-screen flex-col bg-slate-50 bg-[radial-gradient(50rem_24rem_at_50%_-8%,var(--color-indigo-100),transparent_70%)] dark:bg-slate-950 dark:bg-[radial-gradient(50rem_24rem_at_50%_-8%,var(--color-indigo-950),transparent_70%)]">
      <header className="px-4 py-5 sm:px-6">
        <Link href="/" className="inline-flex items-center gap-2 font-semibold">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-900 text-slate-50 dark:bg-slate-100 dark:text-slate-900">
            <KanbanSquare className="h-4 w-4" aria-hidden="true" />
          </span>
          {APP_NAME}
        </Link>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="w-full max-w-md">
          <div className="card p-6 sm:p-8">
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              {title}
            </h1>
            {subtitle && (
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
            )}
            <div className="mt-6">{children}</div>
          </div>
        </div>
      </main>
    </div>
  );
}
