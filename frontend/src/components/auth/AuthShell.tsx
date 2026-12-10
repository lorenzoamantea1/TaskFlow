import type { ReactNode } from "react";
import { BrandMark } from "@/components/ui/BrandMark";

/**
 * Auth suite shell (plan §4.2, user-tuned post-plan): the brand panel was
 * removed at the user's request — the form column is the whole composition,
 * centered on canvas with the brand mark top-left. No card floating in a
 * void, no gradient wash, no mock-board aside.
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
        <BrandMark />
      </header>

      <main className="flex flex-1 flex-col">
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