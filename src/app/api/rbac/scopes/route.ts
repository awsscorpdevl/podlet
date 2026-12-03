import { NextRequest, NextResponse } from "next/server"
import { requireOwner } from "@/lib/rbac/require-owner"
import { addScope, listScopes } from "@/lib/rbac/scopes"
import { rbacErrorResponse, readJsonBody } from "@/lib/rbac/respond"

// GET  /api/rbac/scopes[?rootTable=AcademicClasses][&userId=USR-00002]
//      -> { scopes: [{ role, userId, username, email, rootTable, ids }] }
// POST /api/rbac/scopes { role, userId, rootTable, ids: ["ADC00001", ...] }
//      -> 201 { scope: { role, userId, rootTable, ids, added } }
// Remove: POST /api/rbac/scopes/remove (same body).
//
// Which rows of a root table a user gets while acting as a role
// (rbac.role_scope) - see lib/rbac/scopes.ts. 409 until RBAC is enabled in
// orchestration. Owner only.

export async function GET(request: NextRequest) {
  const denied = await requireOwner()
  if (denied) return denied
  try {
    const params = request.nextUrl.searchParams
    return NextResponse.json({
      scopes: await listScopes({
        rootTable: params.get("rootTable") ?? undefined,
        userId: params.get("userId") ?? undefined,
      }),
    })
  } catch (error) {
    return rbacErrorResponse(error)
  }
}

export async function POST(request: NextRequest) {
  const denied = await requireOwner()
  if (denied) return denied
  try {
    return NextResponse.json({ scope: await addScope(await readJsonBody(request)) }, { status: 201 })
  } catch (error) {
    return rbacErrorResponse(error)
  }
}
