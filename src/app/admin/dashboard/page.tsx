import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { GraduationCap } from "lucide-react"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"
import { SignOutButton } from "./sign-out-button"

export default async function DashboardPage() {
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
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-admin-bg p-6 text-center">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-admin-primary-soft text-admin-primary">
        <GraduationCap className="size-7" />
      </div>
      <div className="space-y-1">
        <p className="text-sm text-admin-muted">Signed in as</p>
        <h1 className="text-2xl font-bold text-admin-text">{session.email}</h1>
      </div>
      <SignOutButton />
    </div>
  )
}
