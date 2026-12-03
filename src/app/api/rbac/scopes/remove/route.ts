import { NextRequest, NextResponse } from "next/server"
import { requireOwner } from "@/lib/rbac/require-owner"
import { removeScope } from "@/lib/rbac/scopes"
import { rbacErrorResponse, readJsonBody } from "@/lib/rbac/respond"

// POST /api/rbac/scopes/remove { role, userId, rootTable, ids }
//   -> { scope: { role, userId, rootTable, ids, removed } }
// Takes those root rows out of the user's scope in the role. A POST (not
// DELETE with a body) so any client can send it. Owner only.
export async function POST(request: NextRequest) {
  const denied = await requireOwner()
  if (denied) return denied
  try {
    return NextResponse.json({ scope: await removeScope(await readJsonBody(request)) })
  } catch (error) {
    return rbacErrorResponse(error)
  }
}
