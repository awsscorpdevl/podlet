import { NextResponse } from "next/server"
import { requireOwner } from "@/lib/rbac/require-owner"
import { listAppUsers } from "@/lib/rbac/app-user-roles"

// GET /api/rbac/users -> { users: [{ id, email, name }] }
// Every app user, for the App User Roles page's user picker. Owner only.
export async function GET() {
  const denied = await requireOwner()
  if (denied) return denied
  try {
    return NextResponse.json({ users: await listAppUsers() })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 500 })
  }
}
