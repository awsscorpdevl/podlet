import { NextRequest, NextResponse } from "next/server"
import { AuthError } from "@/lib/auth/auth-service"
import { getEmailVerificationOtpStatus, resendEmailOtp } from "@/lib/auth/email-verification-service"

// Read-only status check - a page that just got refreshed calls this to
// resync its countdown against the server instead of trusting whatever
// timing it was originally navigated with.
export async function GET(request: NextRequest) {
  const email = request.nextUrl.searchParams.get("email")
  if (!email) {
    return NextResponse.json({ error: "email is required" }, { status: 400 })
  }

  try {
    const result = await getEmailVerificationOtpStatus(email)
    return NextResponse.json(result)
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    throw error
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === "string" ? body.email : null

  if (!email) {
    return NextResponse.json({ error: "email is required" }, { status: 400 })
  }

  try {
    const result = await resendEmailOtp(email)
    return NextResponse.json(result)
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    throw error
  }
}
