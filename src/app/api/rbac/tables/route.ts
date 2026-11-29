import { NextResponse } from "next/server"
import { requireOwner } from "@/lib/rbac/require-owner"
import { listTables } from "@/lib/rbac/tables"

// GET /api/rbac/tables
//   -> { tables: [{ name, columns: [{ name, type, nullable, primaryKey }] }] }
// Every table in the database's "public" schema, A-Z. Owner only - the
// database's structure is for whoever sets up access, not every member.
export async function GET() {
  const denied = await requireOwner()
  if (denied) return denied

  try {
    return NextResponse.json({ tables: await listTables() })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 500 })
  }
}
