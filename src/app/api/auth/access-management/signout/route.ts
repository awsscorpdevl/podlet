import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { SESSION_COOKIE_NAME, destroySession } from "@/lib/auth/session"

export async function POST() {
  const cookieStore = await cookies()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value

  if (sessionId) {
    // Best-effort - the cookie is cleared below regardless of whether the
    // session store could be reached to delete the server-side record.
    await destroySession(sessionId).catch(() => {})
  }
  cookieStore.delete(SESSION_COOKIE_NAME)

  return NextResponse.json({ ok: true })
}
