import { NextRequest, NextResponse } from "next/server"
import { requireOwner } from "@/lib/rbac/require-owner"
import { GroupRoleError } from "@/lib/rbac/group-roles"
import { createAppUserRole, listAppUserRoles } from "@/lib/rbac/app-user-roles"

// GET  /api/rbac/app-user-roles[?userId=USR-00002]
//      -> { appUserRoles: [{ id, userId, roleName, tableObjectId, createdAt, updatedAt }] }
// POST /api/rbac/app-user-roles
//      { userId, roleName, tableObjectId?: { [tableName]: rowKey } } -> 201 { appUserRole }
//
// Which group role an app user acts as, and which row of each table is
// theirs - the key becomes app.user_id when their queries on that table run
// (see lib/rbac/as-group-role.ts's runAsAppUser). Owner only.
// One mapping: /api/rbac/app-user-roles/[id] (PATCH tableObjectId, DELETE).

export async function GET(request: NextRequest) {
  const denied = await requireOwner()
  if (denied) return denied
  try {
    const userId = request.nextUrl.searchParams.get("userId") ?? undefined
    return NextResponse.json({ appUserRoles: await listAppUserRoles(userId) })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function POST(request: NextRequest) {
  const denied = await requireOwner()
  if (denied) return denied
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 })
  }
  try {
    return NextResponse.json({ appUserRole: await createAppUserRole(body) }, { status: 201 })
  } catch (error) {
    return errorResponse(error)
  }
}

export function errorResponse(error: unknown) {
  if (error instanceof GroupRoleError) {
    return NextResponse.json({ error: error.message }, { status: error.status })
  }
  return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 500 })
}
