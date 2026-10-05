import { NextRequest, NextResponse } from "next/server"
import { AuthError } from "@/lib/auth/auth-service"
import { signUp } from "@/lib/auth/signup-service"

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const email = typeof body?.email === "string" ? body.email : null
  const password = typeof body?.password === "string" ? body.password : null
  const confirmPassword = typeof body?.confirmPassword === "string" ? body.confirmPassword : null
  const firstName = typeof body?.firstName === "string" ? body.firstName : null
  const lastName = typeof body?.lastName === "string" ? body.lastName : ""

  if (!email || !password || !confirmPassword || !firstName) {
    return NextResponse.json(
      { error: "email, password, confirmPassword and firstName are required" },
      { status: 400 }
    )
  }

  try {
    const result = await signUp({ email, password, confirmPassword, firstName, lastName })
    return NextResponse.json(result, { status: 201 })
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    throw error
  }
}
