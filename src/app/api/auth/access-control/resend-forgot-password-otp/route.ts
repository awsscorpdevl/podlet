import { NextRequest, NextResponse } from "next/server"
import { getForgotPasswordOtpStatus, resendForgotPasswordOtp } from "@/lib/auth/forgot-password-service"

// Read-only status check - a page that just got refreshed calls this to
// resync its countdown against the server instead of trusting whatever
// timing it was originally navigated with. Same no-enumeration rule as
// the rest of this flow: never reveals whether the email has an account.
export async function GET(request: NextRequest) {
  const email = request.nextUrl.searchParams.get("email")
  if (!email) {
    return NextResponse.json({ error: "email is required" }, { status: 400 })
  }

  const result = await getForgotPasswordOtpStatus(email)
  return NextResponse.json(result)
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === "string" ? body.email : null

  if (!email) {
    return NextResponse.json({ error: "email is required" }, { status: 400 })
  }

  const result = await resendForgotPasswordOtp(email)
  return NextResponse.json(result)
}
