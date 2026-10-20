import Link from "next/link"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"
import { QueryProvider } from "../query-provider"
import { TableAccessPermissionsClient } from "./table-access-permissions-client"

// A full page instead of ManagePermissionsDialog's own modal - same
// content (Sync Permissions + the inline-editable table-access list,
// with its own Field Access/Permission Conditions drill-downs still as
// dialogs), just given real screen space and a real URL instead of
// being squeezed into a dialog opened from the role assignment list.
export default async function RoleAssignmentPermissionsPage({
  params,
}: {
  params: Promise<{ roleAssignmentId: string }>
}) {
  const { roleAssignmentId } = await params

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

  return (
    <div className="min-h-svh bg-admin-bg p-6">
      <div className="mx-auto max-w-5xl">
        <Link
          href="/admin/auth/access-management/role-assignment"
          className="mb-4 inline-block text-sm text-admin-muted hover:text-admin-text"
        >
          {"← Back to role assignments"}
        </Link>
        <h1 className="mb-4 text-2xl font-bold text-admin-text">
          Permissions for role assignment <span className="font-mono">{roleAssignmentId}</span>
        </h1>
        <QueryProvider>
          <TableAccessPermissionsClient roleAssignmentId={roleAssignmentId} />
        </QueryProvider>
      </div>
    </div>
  )
}
