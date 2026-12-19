"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeftRightIcon, Loader2Icon } from "lucide-react"
import { AppSidebar } from "@/components/app-sidebar"
import { Separator } from "@/components/ui/separator"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import {
  SessionProvider,
  SessionUnavailableError,
  fetchSession,
  isOwner,
  mustPickRole,
  signinUrl,
  type SessionUser,
} from "@/lib/session"

// The one sidebar shell, shared by every /admin/** layout that needs it
// (dashboard/layout.tsx, auth/access-management/layout.tsx).
//
// Also where sign-in is checked, in the browser: podlet is a static site, so
// it asks podlet-backend who is signed in (fetchSession) once per page load.
// Nobody: off to sign in, coming back here after. Every page under the
// shell gets the user from useSession() - nothing renders before it's known.
// (The backend checks the session again on every request anyway - this is
// only about what to show.)
//
// Also where a member with more than one role is held to ONE at a time: no
// role picked yet (or one they've lost) sends them to /admin/choose-role;
// otherwise the picked role shows in the sidebar and the top bar, with a way
// to switch. Members with one role and the owner never see any of it.
export function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [user, setUser] = useState<SessionUser | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    fetchSession()
      .then((found) => {
        if (cancelled) return
        if (!found) router.replace(signinUrl())
        else if (mustPickRole(found)) router.replace("/admin/choose-role")
        else setUser(found)
      })
      .catch((error) => {
        if (!cancelled)
          setProblem(error instanceof SessionUnavailableError ? error.message : "Something went wrong. Try again.")
      })
    return () => {
      cancelled = true
    }
  }, [router, attempt])

  if (problem) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-3 bg-admin-bg px-4 text-center">
        <p className="max-w-sm text-sm text-admin-text">{problem}</p>
        <button
          type="button"
          onClick={() => {
            setProblem(null)
            setAttempt((n) => n + 1)
          }}
          className="rounded-md border border-admin-border bg-admin-surface px-3 py-1.5 text-sm text-admin-text hover:bg-admin-surface-soft"
        >
          Try again
        </button>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-admin-bg" aria-busy>
        <Loader2Icon aria-label="Loading" className="size-6 animate-spin text-admin-muted" />
      </div>
    )
  }

  const workingAs = user.workingAs

  return (
    <SessionProvider value={user}>
    <SidebarProvider>
      <AppSidebar email={user.email} isOwner={isOwner(user)} workingAs={workingAs} />
      {/* SidebarProvider's own wrapper is a row flex container (sidebar
          beside this inset) - as a plain flex-1 row item, SidebarInset
          would default to min-width:auto and stretch to fit a wide
          table instead of letting it scroll in place, so "min-w-0"
          here is what actually lets the table's own overflow-x-auto
          wrapper (main-table.tsx) do the clipping. */}
      <SidebarInset className="min-w-0">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-admin-border px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-auto" />
          {workingAs && (
            <Link
              href="/admin/choose-role"
              title="Switch role"
              className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-admin-border bg-admin-surface px-3 py-1 text-xs text-admin-text hover:bg-admin-surface-soft"
            >
              <span className="text-admin-muted">Working as</span>
              <span className="font-medium">{workingAs}</span>
              <ArrowLeftRightIcon aria-hidden className="size-3.5 text-admin-muted" />
            </Link>
          )}
        </header>
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </SidebarInset>
    </SidebarProvider>
    </SessionProvider>
  )
}
