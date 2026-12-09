"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/ui/States";

export default function AppError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto max-w-2xl">
      <ErrorState
        title="This page hit a problem"
        message={error instanceof Error ? error.message : undefined}
        onRetry={retry}
      />
    </div>
  );
}