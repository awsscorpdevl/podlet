"use client"

import { useState } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

// Just the provider boundary - everything passed as "children" can
// still be server-rendered JSX (a Server Component may render this
// Client Component and hand it server-rendered content as children);
// only the UniqueFieldDropdown islands inside actually use React Query.
export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient())
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}
