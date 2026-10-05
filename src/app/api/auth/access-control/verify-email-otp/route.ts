import { cookies } from "next/headers"
import { NextRequest, NextResponse } from "next/server"
import { AuthError } from "@/lib/auth/auth-service"
import { verifyEmailOtp } from "@/lib/auth/email-verification-service"
import { SESSION_COOKIE_NAME, SESSION_TTL_SECONDS, SessionStoreUnavailableError } from "@/lib/auth/session"

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === "string" ? body.email : null
  const otp = typeof body?.otp === "string" ? body.otp : null

  if (!email || !otp) {
    return NextResponse.json({ error: "email and otp are required" }, { status: 400 })
  }

  try {
    const { sessionId, user } = await verifyEmailOtp(email, otp)

    const cookieStore = await cookies()
    cookieStore.set(SESSION_COOKIE_NAME, sessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    })

    return NextResponse.json({ user })
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    if (error instanceof SessionStoreUnavailableError) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    throw error
  }
}
