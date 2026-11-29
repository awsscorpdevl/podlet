import { NextRequest, NextResponse } from "next/server"
import { requireOwner } from "@/lib/rbac/require-owner"
import { deleteAppUserRole, updateAppUserRoleTables } from "@/lib/rbac/app-user-roles"
import { errorResponse } from "../route"

// PATCH  /api/rbac/app-user-roles/[id] { tableObjectId: { [tableName]: rowKey } }
//        -> { appUserRole }   (replaces the whole table -> key map)
// DELETE /api/rbac/app-user-roles/[id] -> { deleted: id }
// Owner only.

type Params = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Params) {
  const denied = await requireOwner()
  if (denied) return denied
  const body = (await request.json().catch(() => null)) as { tableObjectId?: unknown } | null
  try {
    return NextResponse.json({ appUserRole: await updateAppUserRoleTables((await params).id, body?.tableObjectId) })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const denied = await requireOwner()
  if (denied) return denied
  const { id } = await params
  try {
    await deleteAppUserRole(id)
    return NextResponse.json({ deleted: id })
  } catch (error) {
    return errorResponse(error)
  }
}
