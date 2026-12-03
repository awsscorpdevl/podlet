import { NextRequest, NextResponse } from "next/server"
import { requireOwner } from "@/lib/rbac/require-owner"
import { getRootRows } from "@/lib/rbac/scopes"
import { rbacErrorResponse } from "@/lib/rbac/respond"

// GET /api/rbac/scopes/rows?rootTable=AcademicClasses&search=10&page=1&limit=20
//   -> { columns: [...], rows: [{ id, label, values: { [column]: value } }], total, page, limit, labelColumn }
// One page of a root table's rows (all columns) for the scope form's
// row-picker dialog; search matches any column. Reads only. Owner only.
export async function GET(request: NextRequest) {
  const denied = await requireOwner()
  if (denied) return denied
  const params = request.nextUrl.searchParams
  try {
    return NextResponse.json(
      await getRootRows(params.get("rootTable") ?? "", {
        search: params.get("search") ?? undefined,
        page: Number(params.get("page")) || undefined,
        limit: Number(params.get("limit")) || undefined,
      })
    )
  } catch (error) {
    return rbacErrorResponse(error)
  }
}
