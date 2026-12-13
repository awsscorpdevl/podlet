import { cookies } from "next/headers"
import { NextRequest, NextResponse } from "next/server"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession, updateSession } from "@/lib/auth/session"
import { myRoleNames } from "@/lib/rbac/my-roles"

// POST { role } -> the role this signed-in member works as from now on
// (session.activeRole). Only a role they have scopes in is accepted - it
// picks between their own roles, it never grants anything.
export async function POST(request: NextRequest) {
  try {
    const sessionId = (await cookies()).get(SESSION_COOKIE_NAME)?.value
    const session = sessionId ? await getSession(sessionId) : null
    if (!sessionId || !session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    if (session.userAccountType === "owner") {
      return NextResponse.json({ error: "The owner always has full access - there's no role to pick." }, { status: 400 })
    }

    const body = (await request.json().catch(() => null)) as { role?: unknown } | null
    const role = typeof body?.role === "string" ? body.role : ""
    if (!(await myRoleNames(session.userId)).includes(role)) {
      return NextResponse.json({ error: `You don't have the role "${role}".` }, { status: 403 })
    }
    await updateSession(sessionId, { activeRole: role })
    return NextResponse.json({ activeRole: role })
  } catch (error) {
    if (error instanceof SessionStoreUnavailableError) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    throw error
  }
}
