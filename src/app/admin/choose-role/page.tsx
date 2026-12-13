import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"
import { listMyRoles } from "@/lib/rbac/my-roles"
import { RolePicker } from "./role-picker"

// /admin/choose-role: a member with more than one role (e.g. class teacher
// of 5A and subject teacher of Maths in 6B) picks which one they work as
// right now - every page then shows only that role's tables and rows, so
// the two are never mixed on one screen. AdminShell sends them here until
// they've picked; the "Working as" button brings them back to switch.
export default async function Page() {
  const sessionId = (await cookies()).get(SESSION_COOKIE_NAME)?.value
  const session = sessionId
    ? await getSession(sessionId).catch((error) => {
        if (error instanceof SessionStoreUnavailableError) return null
        throw error
      })
    : null
  if (!session) redirect("/admin/auth/access-control/signin")
  if (session.userAccountType === "owner") redirect("/admin/dashboard")

  const roles = await listMyRoles(session.userId)
  if (roles.length === 1 && !session.activeRole) redirect("/admin/dashboard")
  const current = roles.some((role) => role.name === session.activeRole) ? (session.activeRole ?? null) : null

  return (
    <div className="flex min-h-svh items-start justify-center bg-admin-bg px-4 py-10 sm:items-center">
      <div className="w-full max-w-lg">
        <h1 className="text-xl font-bold text-admin-text sm:text-2xl">How are you working right now?</h1>
        <p className="mt-1 text-sm text-admin-muted">
          You have more than one role. Pick one - you&apos;ll see only its classes and students. You can switch any time
          from &quot;Working as&quot; at the top.
        </p>
        {roles.length === 0 ? (
          <p className="mt-6 rounded-xl border border-admin-border bg-admin-surface px-4 py-6 text-center text-sm text-admin-muted">
            You don&apos;t have a role yet - ask the school&apos;s admin to give you one.
          </p>
        ) : (
          <RolePicker roles={roles} current={current} />
        )}
      </div>
    </div>
  )
}
