import { NextRequest, NextResponse } from "next/server"
import { requireOwner } from "@/lib/rbac/require-owner"
import {
  GroupRoleError,
  createGroupRole,
  queryGroupRoles,
  validateGroupRoleName,
  type GroupRoleListOptions,
} from "@/lib/rbac/group-roles"

// GET  /api/rbac/group-roles?search=teach&members=with&sortBy=name&sortDirection=asc&page=1&limit=10
//      -> { groupRoles: [{ name, createdAt, memberCount }], total, page, limit }
// POST /api/rbac/group-roles { name } -> 201 { groupRole: { name, createdAt, memberCount } }
// DELETE is per role: /api/rbac/group-roles/[name]
//
// Postgres group roles created by this app only - see lib/rbac/group-roles.ts
// for how Postgres's and Neon's own roles are kept out. Owner only.

const SORT_FIELDS = ["name", "createdAt", "memberCount"] as const

export async function GET(request: NextRequest) {
  const denied = await requireOwner()
  if (denied) return denied

  // Anything missing or not recognised is simply ignored (default used).
  const params = request.nextUrl.searchParams
  const sortBy = params.get("sortBy")
  const members = params.get("members")
  const options: GroupRoleListOptions = {
    search: params.get("search") ?? undefined,
    members: members === "with" || members === "without" ? members : undefined,
    sortBy: SORT_FIELDS.find((field) => field === sortBy),
    sortDirection: params.get("sortDirection") === "desc" ? "desc" : "asc",
    page: Number(params.get("page")) || undefined,
    limit: Number(params.get("limit")) || undefined,
  }

  try {
    return NextResponse.json(await queryGroupRoles(options))
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const denied = await requireOwner()
  if (denied) return denied

  const body = await request.json().catch(() => null)
  try {
    const name = validateGroupRoleName((body as { name?: unknown } | null)?.name)
    return NextResponse.json({ groupRole: await createGroupRole(name) }, { status: 201 })
  } catch (error) {
    if (error instanceof GroupRoleError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 500 })
  }
}
