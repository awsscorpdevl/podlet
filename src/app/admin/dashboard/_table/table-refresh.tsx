"use client"

import { createContext, useContext } from "react"
import { useRouter } from "next/navigation"
import { QueryClientContext } from "@tanstack/react-query"
import { Loader2 } from "lucide-react"

// One loading state for a table page. Every way the list reloads - Save /
// Create / Delete / Promote (refresh: the rows are read again), and sort /
// filter / search / page / tab (navigate: a new URL, so new rows) - goes
// through here. The table (ChunkTable) says when its rows are loading
// ("pending"), so RefreshOverlay dims and locks the old ones until the new
// ones arrive, instead of showing old values as if current.

interface TableRefresh {
  pending: boolean
  refresh: () => void
  navigate: (url: string) => void
}

const Context = createContext<TableRefresh | null>(null)

export function TableRefreshProvider({
  children,
  pending,
  refresh,
}: {
  children: React.ReactNode
  pending: boolean
  refresh: () => void
}) {
  const router = useRouter()
  const value: TableRefresh = {
    pending,
    refresh,
    navigate: (url) => router.push(url, { scroll: false }),
  }
  return <Context.Provider value={value}>{children}</Context.Provider>
}

/**
 * The table page's loading state. Outside one (e.g. a dialog on another
 * page): refresh re-reads every list loaded on the page, never pending.
 */
export function useTableRefresh(): TableRefresh {
  const router = useRouter()
  const queryClient = useContext(QueryClientContext)
  return (
    useContext(Context) ?? {
      pending: false,
      refresh: () => void queryClient?.invalidateQueries(),
      navigate: (url) => router.push(url),
    }
  )
}

/** A link that loads through the table's loading state (pages, tabs). */
export function TableLink({
  href,
  className,
  children,
  ...rest
}: { href: string; className?: string; children: React.ReactNode } & Omit<
  React.AnchorHTMLAttributes<HTMLAnchorElement>,
  "href" | "onClick"
>) {
  const { navigate } = useTableRefresh()
  return (
    <a
      href={href}
      className={className}
      onClick={(event) => {
        // A new tab / window still opens normally.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
        event.preventDefault()
        navigate(href)
      }}
      {...rest}
    >
      {children}
    </a>
  )
}

/**
 * While the list reloads: what's on screen stays put (no jumping) but is
 * dimmed and can't be tapped, with a small "Updating..." spinner - then the
 * new values just appear. It only shows after a short moment, so a fast
 * reload doesn't flicker.
 */
export function RefreshOverlay({ children }: { children: React.ReactNode }) {
  const { pending } = useTableRefresh()
  return (
    <div className="relative" aria-busy={pending}>
      <div
        className={`transition-opacity ${pending ? "pointer-events-none select-none opacity-50 delay-150 duration-200" : "opacity-100 duration-150"}`}
        // Keyboard can't reach it either while it reloads.
        inert={pending}
      >
        {children}
      </div>
      {pending && (
        <div className="pointer-events-auto absolute inset-0 z-10 cursor-wait">
          <div className="sticky top-4 flex justify-center pt-4">
            <span className="inline-flex animate-in items-center gap-2 rounded-full border border-admin-border bg-admin-surface px-3 py-1.5 text-xs font-medium text-admin-text shadow-md fade-in delay-150 fill-mode-both">
              <Loader2 aria-hidden className="size-3.5 animate-spin" />
              Updating…
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
