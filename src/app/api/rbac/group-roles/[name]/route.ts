import { NextRequest, NextResponse } from "next/server"
import { requireOwner } from "@/lib/rbac/require-owner"
import { GroupRoleError, deleteGroupRole } from "@/lib/rbac/group-roles"

// DELETE /api/rbac/group-roles/[name] -> { deleted: name }
// Only a role this app created, and only once it has no members - see
// deleteGroupRole. 404 for any other name (including Postgres/Neon roles).
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const denied = await requireOwner()
  if (denied) return denied

  const { name } = await params
  try {
    await deleteGroupRole(name)
    return NextResponse.json({ deleted: name })
  } catch (error) {
    if (error instanceof GroupRoleError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 500 })
  }
}
