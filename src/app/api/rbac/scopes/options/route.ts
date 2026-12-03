import { NextResponse } from "next/server"
import { requireOwner } from "@/lib/rbac/require-owner"
import { getScopeOptions } from "@/lib/rbac/scopes"
import { rbacErrorResponse } from "@/lib/rbac/respond"

// GET /api/rbac/scopes/options
//   -> { rbacEnabled, users: [{ id, username, email }], rootTables: [...] }
// Choices for the Roles & Scopes page's scope form (rows come from
// /api/rbac/scopes/rows). Reads only. Owner only.
export async function GET() {
  const denied = await requireOwner()
  if (denied) return denied
  try {
    return NextResponse.json(await getScopeOptions())
  } catch (error) {
    return rbacErrorResponse(error)
  }
}
