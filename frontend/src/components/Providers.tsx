"use client";

import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/Toaster";
import { useThemeSync } from "@/hooks/useThemeSync";
import { useAuthStore } from "@/stores/auth";

function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        staleTime: 5_000,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
    },
  });
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  useThemeSync();

  useEffect(() => {
    const store = useAuthStore.getState();
    void store
      .bootstrap()
      .finally(() => useAuthStore.getState().markReady());
  }, []);

  useEffect(() => {
    const refetch = () => queryClient.invalidateQueries();
    window.addEventListener("online", refetch);
    return () => window.removeEventListener("online", refetch);
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster />
    </QueryClientProvider>
  );
}
