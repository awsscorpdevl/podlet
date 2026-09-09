import { NextRequest, NextResponse } from "next/server"
import { forgotPassword } from "@/lib/auth/forgot-password-service"

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === "string" ? body.email : null

  if (!email) {
    return NextResponse.json({ error: "email is required" }, { status: 400 })
  }

  const result = await forgotPassword(email)
  return NextResponse.json(result)
}
