import { NextRequest, NextResponse } from "next/server"
import { AuthError } from "@/lib/auth/auth-service"
import { resetPassword } from "@/lib/auth/forgot-password-service"

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === "string" ? body.email : null
  const resetToken = typeof body?.resetToken === "string" ? body.resetToken : null
  const password = typeof body?.password === "string" ? body.password : null
  const confirmPassword = typeof body?.confirmPassword === "string" ? body.confirmPassword : null

  if (!email || !resetToken || !password || !confirmPassword) {
    return NextResponse.json(
      { error: "email, resetToken, password and confirmPassword are required" },
      { status: 400 }
    )
  }

  try {
    await resetPassword(email, resetToken, password, confirmPassword)
    return NextResponse.json({ ok: true })
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    throw error
  }
}
