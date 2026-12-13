import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"
import { describeTable } from "@/lib/query/table-meta"
import { callerOf } from "@/lib/query/run"
import { EnumTabs } from "../table/[backendId]/enum-tabs"
import { parseFilterParam } from "../table/[backendId]/filter-param"
import { QueryProvider } from "../table/[backendId]/query-provider"
import { CourseSubjectsBoard } from "./course-subjects-board"

// Tables -> Course subjects: which subjects each course teaches (the
// CourseSubjects many-to-many table), as a board of course cards with
// subject chips. A tab per session on top - the same URL filter as the
// Courses page's tabs (FILTER(C.session:[...])), so links between the two
// keep the picked session.
const SESSION_FIELD = "C.session"

export default async function Page({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const sessionId = (await cookies()).get(SESSION_COOKIE_NAME)?.value
  const session = sessionId
    ? await getSession(sessionId).catch((error) => {
        if (error instanceof SessionStoreUnavailableError) return null
        throw error
      })
    : null
  if (!session) redirect("/admin/auth/access-control/signin")

  // The session values come from the Courses table's session enum.
  const courses = await describeTable("courses", callerOf(session)).catch(() => null)
  const sessions = courses?.metadata.columns.find((column) => column.column === "session")?.enumValues ?? []

  // Whether this user may add / remove course subjects (their role's grants;
  // the owner may always) - the board hides what they can't use.
  const links = await describeTable("course-subjects", callerOf(session)).catch(() => null)
  const canCreate = links?.permissions.canCreate ?? false
  const canDelete = links?.permissions.canDelete ?? false

  const active = parseFilterParam((await searchParams).filter)[SESSION_FIELD] ?? []
  // One tab picked = that session; "All" (or several) = every session.
  const current = active.length === 1 ? active[0] : null

  return (
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto max-w-6xl">
        <h1 className="mb-1 text-xl sm:text-2xl font-bold text-admin-text">Course subjects</h1>
        <p className="mb-4 text-sm text-admin-muted">Which subjects each course teaches.</p>
        {sessions.length > 0 && <EnumTabs field={SESSION_FIELD} values={sessions} active={active} />}
        <QueryProvider>
          {/* Keyed by session so the board starts fresh on a tab change. */}
          <CourseSubjectsBoard
            key={current ?? "all"}
            session={current}
            canCreate={canCreate}
            canDelete={canDelete}
            isOwner={session.userAccountType === "owner"}
          />
        </QueryProvider>
      </div>
    </div>
  )
}
