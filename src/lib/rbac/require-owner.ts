import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"

// For the /api/rbac routes: a ready-to-return 401/403 response, or null
// when the caller is the signed-in account owner. Roles and scopes decide
// what others can access, so only the owner may manage them.
export async function requireOwner(): Promise<NextResponse | null> {
  const sessionId = (await cookies()).get(SESSION_COOKIE_NAME)?.value
  const session = sessionId
    ? await getSession(sessionId).catch((error) => {
        if (error instanceof SessionStoreUnavailableError) return null
        throw error
      })
    : null
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (session.userAccountType !== "owner") {
    return NextResponse.json({ error: "Only the account owner can manage roles and scopes." }, { status: 403 })
  }
  return null
}
