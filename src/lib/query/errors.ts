import { NextResponse } from "next/server"
import { getPool } from "@/lib/db/pool"
import { RowListValidationError } from "@/lib/compiler/sql-fields"
import { RbacRuntimeError } from "@/lib/rbac/as-group-role"
import { OrchestrationAccessError } from "./definitions"
import { QueryRequestError } from "./types"

// A failed query, as the JSON reply a frontend can show. Postgres's own
// refusals get a plain message instead of their raw text.
// body: what the caller sent, so a duplicate can name the value they typed.
export async function queryErrorResponse(error: unknown, body?: Record<string, unknown>) {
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

  const table = typeof (error as { table?: unknown })?.table === "string" ? (error as { table: string }).table : null
  const constraintName =
    typeof (error as { constraint?: unknown })?.constraint === "string" ? (error as { constraint: string }).constraint : null

  switch (code) {
    case "42501": {
      // The caller's role refused it: a row policy, or no grant at all.
      const rlsTable = /row-level security policy for table "([^"]+)"/i.exec(message)?.[1]
      if (rlsTable) {
        return NextResponse.json(
          {
            error:
              `Your role's row rules don't allow saving this row in ${rlsTable} ` +
              `(for example, it belongs to a class that isn't yours). The admin can change the rules on the Access page.`,
          },
          { status: 403 }
        )
      }
      const deniedOn = /permission denied for (?:table|relation|sequence) "?([^"\s]+)"?/i.exec(message)?.[1]
      return NextResponse.json(
        {
          error: deniedOn
            ? `Your role has no permission for this on ${deniedOn}. The admin can grant it on the Access page.`
            : `Your role isn't allowed to do this (${message}).`,
        },
        { status: 403 }
      )
    }
    case "23505": {
      // Postgres leaves out the clashing value when row rules are on, so the
      // field comes from the constraint itself - and the value from the body.
      const info = await constraintInfo(constraintName, table)
      if (info?.note) return NextResponse.json({ error: info.note }, { status: 409 })
      if (info?.columns.length) {
        const values = info.columns
          .map((column) => (body && body[column] != null && body[column] !== "" ? `${column} "${String(body[column])}"` : column))
          .join(" and ")
        return NextResponse.json(
          {
            error:
              `Already exists: another ${info.table} row has the same ${values}. ` +
              (info.columns.length > 1 ? "That combination may appear only once." : "It must be unique."),
          },
          { status: 409 }
        )
      }
      return NextResponse.json(
        { error: `That would create a duplicate${detailText} Each of those values (or combinations) may appear only once.` },
        { status: 409 }
      )
    }
    case "23514": {
      // A CHECK rule; its comment (if any) is the message to show.
      const info = await constraintInfo(constraintName, table)
      return NextResponse.json(
        {
          error:
            info?.note ??
            `This breaks the rule "${constraintName ?? "check"}" on ${info?.table ?? table ?? "the table"}` +
              (info?.columns.length ? ` (${info.columns.join(", ")}).` : "."),
        },
        { status: 400 }
      )
    }
    case "22007":
    case "22008":
      return NextResponse.json(
        { error: `A date or time isn't in a format the database accepts (${message}). Use YYYY-MM-DD, e.g. 2022-01-26.` },
        { status: 400 }
      )
    case "22P02": {
      // A value outside a fixed list (enum): name the allowed ones.
      const enumMatch = /invalid input value for enum "?([^":]+)"?: "(.*)"$/.exec(message)
      if (enumMatch) {
        const allowed = await enumValues(enumMatch[1])
        if (allowed.length) {
          return NextResponse.json(
            { error: `"${enumMatch[2]}" isn't one of the allowed values: ${allowed.join(", ")}.` },
            { status: 400 }
          )
        }
      }
      return NextResponse.json({ error: `A value doesn't match its column's type (${message}).` }, { status: 400 })
    }
    case "23503":
      return NextResponse.json({ error: `That refers to something that doesn't exist${detailText}` }, { status: 409 })
    case "23502":
      return NextResponse.json(
        {
          error:
            typeof (error as { column?: unknown })?.column === "string"
              ? `${(error as { column: string }).column} is required${table ? ` in ${table}` : ""}.`
              : `A required value is missing (${message}).`,
        },
        { status: 400 }
      )
  }
  // A filter/sort the SQL compiler couldn't read - the request's fault.
  if (message.startsWith("raw-sql-compiler:")) {
    return NextResponse.json({ error: message.replace(/^raw-sql-compiler:\s*/, "") }, { status: 400 })
  }
  console.error("query failed", error)
  return NextResponse.json({ error: message || "Request failed" }, { status: 500 })
}

// A constraint's table, columns and comment (the admin's own message for it).
async function constraintInfo(name: string | null, table: string | null) {
  if (!name) return null
  try {
    const { rows } = await getPool().query<{ table: string; columns: string[] | null; note: string | null }>(
      `SELECT c.conrelid::regclass::text AS "table",
              ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY AS k(num, pos)
                      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num ORDER BY k.pos) AS columns,
              obj_description(c.oid, 'pg_constraint') AS note
         FROM pg_constraint c
        WHERE c.conname = $1 AND c.connamespace = 'public'::regnamespace
          AND ($2::text IS NULL OR c.conrelid = to_regclass(format('public.%I', $2::text)))
        LIMIT 1`,
      [name, table]
    )
    const row = rows[0]
    return row ? { table: row.table.replace(/^"|"$/g, ""), columns: row.columns ?? [], note: row.note } : null
  } catch {
    return null
  }
}

// An enum type's values, in order (e.g. Students_caste_enum -> SC, ST, ...).
async function enumValues(typeName: string): Promise<string[]> {
  try {
    const { rows } = await getPool().query<{ label: string }>(
      `SELECT e.enumlabel AS label FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = $1 ORDER BY e.enumsortorder`,
      [typeName]
    )
    return rows.map((row) => row.label)
  } catch {
    return []
  }
}
