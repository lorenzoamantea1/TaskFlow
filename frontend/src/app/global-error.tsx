"use client";

import { useEffect } from "react";
import { KanbanSquare, RefreshCw } from "lucide-react";
// global-error replaces the root layout when it crashes, so it inherits
// neither the app's global styles nor the theme init script — import both
// explicitly (Next 16 global-error convention: own <html>/<body>).
import "./globals.css";
import { APP_NAME } from "@/utils/cn";

/**
 * Root-layout crash boundary (IMPROVEMENT_PLAN §5.7): the last line of
 * defense when the root layout itself throws — `app/error.tsx` and
 * `(app)/error.tsx` only cover errors below the root layout.
 *
 * The recovery button uses the boundary's `retry()` (Next 16 error.md):
 * it re-renders the root layout in place, which is the framework-native
 * equivalent of a reload without dropping the URL or browser state.
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    // Surface the failure in the console (and any attached error reporter);
    // the UI below only shows a generic message in production builds.
    console.error(error);
  }, [error]);

  return (
    // global-error must include its own html and body tags.
    <html lang="en" className="h-full" suppressHydrationWarning>
      <head>
        <title>{APP_NAME} — something went wrong</title>
        {/* Parser-blocking on purpose (FOUC guard), as in layout.tsx. */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/theme-init.js" />
      </head>
      <body className="grid min-h-full place-items-center bg-canvas px-4 text-ink-1 antialiased">
        <main className="w-full max-w-md text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-lg bg-ink-1 text-canvas">
            <KanbanSquare className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="mt-4 text-xl font-medium text-ink-1">
            {APP_NAME} hit a critical error
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-ui text-ink-3">
            The application could not recover from an unexpected error. Try
            again. If the problem persists, a full page reload usually clears
            it.
          </p>
          <div className="mt-6 flex justify-center">
            <button type="button" onClick={retry} className="btn btn-primary">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}