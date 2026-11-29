import { NextRequest, NextResponse } from "next/server"
import { requireOwner } from "@/lib/rbac/require-owner"
import { GroupRoleError } from "@/lib/rbac/group-roles"
import { getTablePermissions, updateTablePermissions, type PermissionChange } from "@/lib/rbac/table-permissions"

// GET /api/rbac/tables/[table]/permissions
//   -> { table, columns: [...], rlsEnabled, roles: [{ role, canCreate, canDelete,
//        columns: { [column]: { canRead, canUpdate } },
//        rowPolicies: [{ id, commands, column, operator, values, condition }] }] }
//   Every group role created here, and what it may do on this table.
//
// PUT /api/rbac/tables/[table]/permissions
//   { role, canCreate?, canDelete?, columns?: { [column]: { canRead?, canUpdate? } },
//     rowPolicies?: [{ id?, commands, column, operator, values }], rlsEnabled? }
//   -> { permissions: <that role's entry, as above>, rlsEnabled }
//   Create/delete are for whole rows; read/update are per column; row rules
//   limit which rows, for the actions ticked on each (commands: any of
//   SELECT, INSERT, UPDATE, DELETE; operator: equals | not_equals | one_of |
//   is_current_user - the last takes no values and matches the column
//   against app.user_id, see lib/rbac/as-group-role.ts).
//   "rowPolicies" is the role's full list: ones with an id are kept (their
//   commands updated), new ones (no id) created, missing ones removed.
//   "rlsEnabled" switches row rules on/off for the whole table. Anything
//   left out of the body stays as it is.
//
// Owner only. See lib/rbac/table-permissions.ts and row-policies.ts.

export async function GET(_request: NextRequest, { params }: { params: Promise<{ table: string }> }) {
  const denied = await requireOwner()
  if (denied) return denied

  const { table } = await params
  try {
    return NextResponse.json(await getTablePermissions(table))
  } catch (error) {
    return errorResponse(error)
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ table: string }> }) {
  const denied = await requireOwner()
  if (denied) return denied

  const { table } = await params
  const body = (await request.json().catch(() => null)) as ({ role?: unknown } & PermissionChange) | null
  if (!body || typeof body.role !== "string") {
    return NextResponse.json({ error: 'Request body must include a "role" string.' }, { status: 400 })
  }
  const invalid = invalidChange(body)
  if (invalid) {
    return NextResponse.json({ error: invalid }, { status: 400 })
  }

  try {
    return NextResponse.json(
      await updateTablePermissions(table, body.role, {
        canCreate: body.canCreate,
        canDelete: body.canDelete,
        columns: body.columns,
        rowPolicies: body.rowPolicies,
        rlsEnabled: body.rlsEnabled,
      })
    )
  } catch (error) {
    return errorResponse(error)
  }
}

// Every flag that's sent must be true or false.
function invalidChange(body: PermissionChange): string | null {
  for (const key of ["canCreate", "canDelete", "rlsEnabled"] as const) {
    if (body[key] !== undefined && typeof body[key] !== "boolean") return `"${key}" must be true or false.`
  }
  // Each rule's own fields are checked in row-policies.ts.
  if (body.rowPolicies !== undefined && !Array.isArray(body.rowPolicies)) {
    return '"rowPolicies" must be a list of rules.'
  }
  if (body.columns === undefined) return null
  if (typeof body.columns !== "object" || body.columns === null || Array.isArray(body.columns)) {
    return '"columns" must be an object of { canRead, canUpdate } per column.'
  }
  for (const [column, flags] of Object.entries(body.columns)) {
    for (const key of ["canRead", "canUpdate"] as const) {
      const value = (flags as Record<string, unknown> | null)?.[key]
      if (value !== undefined && typeof value !== "boolean") return `"columns.${column}.${key}" must be true or false.`
    }
  }
  return null
}

function errorResponse(error: unknown) {
  if (error instanceof GroupRoleError) {
    return NextResponse.json({ error: error.message }, { status: error.status })
  }
  // A row rule value that doesn't fit its column's type, e.g. "abc" for a date.
  const code = (error as { code?: string })?.code
  if (code === "22P02" || code === "22007" || code === "22008") {
    return NextResponse.json(
      { error: `A row rule value doesn't match its column's type (${error instanceof Error ? error.message : ""}).` },
      { status: 400 }
    )
  }
  return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 500 })
}
