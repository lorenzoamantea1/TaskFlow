"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/ui/States";

export default function RootError({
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
    <div className="mx-auto flex min-h-screen max-w-2xl items-center px-4">
      <ErrorState
        className="w-full"
        title="Something went wrong"
        message={error instanceof Error ? error.message : undefined}
        onRetry={retry}
      />
    </div>
  );
}