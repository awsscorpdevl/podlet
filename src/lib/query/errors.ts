import { NextResponse } from "next/server"
import { RowListValidationError } from "@/lib/compiler/sql-fields"
import { RbacRuntimeError } from "@/lib/rbac/as-group-role"
import { OrchestrationAccessError } from "./definitions"
import { QueryRequestError } from "./types"

// A failed query, as the JSON reply a frontend can show. Postgres's own
// refusals get a plain message instead of their raw text.
export function queryErrorResponse(error: unknown) {
  if (error instanceof RowListValidationError) {
    // Every bad row at once, for an upload preview to highlight.
    return NextResponse.json({ error: error.message, field: error.field, rowErrors: error.rowErrors }, { status: 422 })
  }
  if (
    error instanceof QueryRequestError ||
    error instanceof RbacRuntimeError ||
    error instanceof OrchestrationAccessError
  ) {
    return NextResponse.json({ error: error.message }, { status: error.status })
  }

  const code = (error as { code?: unknown })?.code
  const message = error instanceof Error ? error.message : ""
  const detail = (error as { detail?: unknown })?.detail
  const detailText = typeof detail === "string" ? `: ${detail.replace(/^Key /, "")}` : "."

  switch (code) {
    case "42501":
      // The caller's role refused it: no grant, or a row policy.
      return NextResponse.json(
        {
          error: /row-level security/i.test(message)
            ? "Your role's row rules don't allow this row."
            : `Your role isn't allowed to do this (${message}).`,
        },
        { status: 403 }
      )
    case "22007":
    case "22008":
      return NextResponse.json(
        { error: `A date or time isn't in a format the database accepts (${message}). Use YYYY-MM-DD, e.g. 2022-01-26.` },
        { status: 400 }
      )
    case "22P02":
      return NextResponse.json({ error: `A value doesn't match its column's type (${message}).` }, { status: 400 })
    case "23505":
      return NextResponse.json(
        { error: `That would create a duplicate${detailText} Each of those values (or combinations) may appear only once.` },
        { status: 409 }
      )
    case "23503":
      return NextResponse.json({ error: `That refers to something that doesn't exist${detailText}` }, { status: 409 })
    case "23502":
      return NextResponse.json({ error: `A required value is missing (${message}).` }, { status: 400 })
  }
  // A filter/sort the SQL compiler couldn't read - the request's fault.
  if (message.startsWith("raw-sql-compiler:")) {
    return NextResponse.json({ error: message.replace(/^raw-sql-compiler:\s*/, "") }, { status: 400 })
  }
  console.error("query failed", error)
  return NextResponse.json({ error: message || "Request failed" }, { status: 500 })
}
