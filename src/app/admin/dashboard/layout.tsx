import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"
import { AppSidebar } from "@/components/app-sidebar"
import { Separator } from "@/components/ui/separator"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"

// Wraps every /admin/dashboard/** page in the sidebar shell - this is
// also where the session is authoritatively checked for the whole
// subtree now (proxy.ts's own check upstream is deliberately just
// optimistic cookie-presence routing, not this). A page nested under
// here that still does its own getSession() check too (e.g. table/
// [backendId]/page.tsx) is now redundant, not wrong - this layout
// already guarantees a session by the time any child renders.
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value

  const session = sessionId
    ? await getSession(sessionId).catch((error) => {
        if (error instanceof SessionStoreUnavailableError) return null
        throw error
      })
    : null

  if (!session) {
    redirect("/admin/auth/signin")
  }

  return (
    <SidebarProvider>
      <AppSidebar email={session.email} />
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
        </header>
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  )
}
