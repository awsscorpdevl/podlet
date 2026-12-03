import { cookies } from "next/headers"
import { NextRequest, NextResponse } from "next/server"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"
import { queryErrorResponse } from "@/lib/query/errors"
import { describeTable } from "@/lib/query/table-meta"

// GET /api/tables/students -> what the table pages need about one table:
// its columns (from the database), what the caller may do on it (their
// group role's grants; the owner may do everything), and its queries
// (students.get, students.create, ... - see lib/query/table-meta.ts).
export async function GET(_request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params
  try {
    const sessionId = (await cookies()).get(SESSION_COOKIE_NAME)?.value
    const session = sessionId
      ? await getSession(sessionId).catch((error) => {
          if (error instanceof SessionStoreUnavailableError) return null
          throw error
        })
      : null
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

    const meta = await describeTable(name, { userId: session.userId, isOwner: session.userAccountType === "owner" })
    if (!meta) return NextResponse.json({ error: `No table with queries named "${name}".` }, { status: 404 })
    return NextResponse.json(meta)
  } catch (error) {
    return queryErrorResponse(error)
  }
}
