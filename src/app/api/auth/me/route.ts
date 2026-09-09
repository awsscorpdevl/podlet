import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"

export async function GET() {
  const cookieStore = await cookies()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value
  if (!sessionId) {
    return NextResponse.json({ user: null })
  }

  try {
    const session = await getSession(sessionId)
    if (!session) {
      return NextResponse.json({ user: null })
    }
    return NextResponse.json({ user: { id: session.userId, email: session.email } })
  } catch (error) {
    if (error instanceof SessionStoreUnavailableError) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    throw error
  }
}
