import { cookies } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"
import { ArrowLeftRightIcon } from "lucide-react"
import { myRoleNames, roleLabel } from "@/lib/rbac/my-roles"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"
import { AppSidebar } from "@/components/app-sidebar"
import { Separator } from "@/components/ui/separator"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"

// The one sidebar shell, shared by every /admin/** layout that needs
// it (dashboard/layout.tsx, auth/access-management/layout.tsx) - a
// page previously only saw this chrome if it happened to live under
// /admin/dashboard/**; anything outside that tree (e.g. the user-
// management table under /admin/auth/access-management/) got no
// sidebar at all, since Next.js layouts only cascade to their own
// route subtree. Each caller just renders <AdminShell>{children}
// </AdminShell> instead of duplicating this.
//
// Also where the session is authoritatively checked for whichever
// subtree renders this - proxy.ts's own check upstream is deliberately
// just optimistic cookie-presence routing, not this. A page nested
// under a caller of this shell that still does its own getSession()
// check too (e.g. table/[backendId]/page.tsx) is now redundant, not
// wrong - this shell already guarantees a session by the time any
// child renders.
//
// Also where a member with more than one role is held to ONE at a time: no
// role picked yet (or one they've lost) sends them to /admin/choose-role;
// otherwise the picked role shows in the sidebar and the top bar, with a way
// to switch. Members with one role and the owner never see any of it.
export async function AdminShell({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value

  const session = sessionId
    ? await getSession(sessionId).catch((error) => {
        if (error instanceof SessionStoreUnavailableError) return null
        throw error
      })
    : null

  if (!session) {
    redirect("/admin/auth/access-control/signin")
  }

  let workingAs: string | null = null
  if (session.userAccountType !== "owner") {
    const roles = await myRoleNames(session.userId)
    if (roles.length > 1) {
      if (!session.activeRole || !roles.includes(session.activeRole)) redirect("/admin/choose-role")
      workingAs = roleLabel(session.activeRole)
    }
  }

  return (
    <SidebarProvider>
      <AppSidebar email={session.email} isOwner={session.userAccountType === "owner"} workingAs={workingAs} />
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
  )
}
