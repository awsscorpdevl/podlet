import { NextResponse } from "next/server"
import { RbacRuntimeError } from "@/lib/rbac/as-group-role"

// Turns a thrown error into the /api/rbac routes' JSON reply: our own
// refusals keep their status, anything else is a 500 with its message.
export function rbacErrorResponse(error: unknown) {
  if (error instanceof RbacRuntimeError) {
    return NextResponse.json({ error: error.message }, { status: error.status })
  }
  return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 500 })
}

/** The request's JSON body as an object, or {} when it has none. */
export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null)
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
}
