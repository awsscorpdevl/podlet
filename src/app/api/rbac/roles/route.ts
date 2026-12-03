import { NextResponse } from "next/server"
import { requireOwner } from "@/lib/rbac/require-owner"
import { listRoles } from "@/lib/rbac/roles"
import { rbacErrorResponse } from "@/lib/rbac/respond"

// GET /api/rbac/roles -> { roles: [{ name, createdHere, memberCount }] }
//
// Read only: the database group roles, for the Scopes page's role picker.
// Roles and their permissions / row policies are created by the admin in
// orchestration's Access page, not here (see lib/rbac/roles.ts). Owner only.
export async function GET() {
  const denied = await requireOwner()
  if (denied) return denied
  try {
    return NextResponse.json({ roles: await listRoles() })
  } catch (error) {
    return rbacErrorResponse(error)
  }
}
