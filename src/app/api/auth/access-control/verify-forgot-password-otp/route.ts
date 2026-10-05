import { NextRequest, NextResponse } from "next/server"
import { AuthError } from "@/lib/auth/auth-service"
import { verifyForgotPasswordOtp } from "@/lib/auth/forgot-password-service"

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === "string" ? body.email : null
  const otp = typeof body?.otp === "string" ? body.otp : null

  if (!email || !otp) {
    return NextResponse.json({ error: "email and otp are required" }, { status: 400 })
  }

  try {
    const result = await verifyForgotPasswordOtp(email, otp)
    return NextResponse.json(result)
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    throw error
  }
}
