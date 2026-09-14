import { NextRequest, NextResponse } from "next/server"
import { fakeDb } from "@/app/api/data/fake-db"
import { Compiler, type UniversalQueryChunk } from "@/lib/compiler/compiler"
import { getPool } from "@/lib/db/pool"

// One generic dynamic route, no business logic:
//   backendId -> find chunk -> compiler.compile -> real parameterized
//   query -> response.
// All tokenizing/parsing/codegen logic lives in @/lib/compiler/compiler.ts.

const compiler = new Compiler()

// "?sorting[name]=asc&sorting[AcademicClass.name]=desc" arrives as two
// literal keys ("sorting[name]", "sorting[AcademicClass.name]") - plain
// URLSearchParams doesn't understand the brackets as nesting. This turns
// that bracket notation into values.sorting = [{ name: "asc" },
// { "AcademicClass.name": "desc" }] - an array of single-key objects, in
// the order the caller sent them, not one merged object - so a chunk's
// "$$name" ref to an "object"-typed variable sees the ordered list
// CodeGeneration expects. Every other query param (including a declared
// "$$name" variable's value) passes through unchanged.
//
// "filter[field]=value" works the same way, but a field can have more
// than one value - "?filter[academicClassId]=a,b" becomes values.filter =
// [{ academicClassId: ["a", "b"] }] - always an array of values, even for
// one value, so a chunk never has to special-case "one value" vs "many".
function parseQueryValues(searchParams: URLSearchParams): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const [key, value] of searchParams.entries()) {
    const match = key.match(/^([^[\]]+)\[([^[\]]+)\]$/)
    if (!match) {
      values[key] = value
      continue
    }
    const [, group, field] = match
    const list = (values[group] ??= []) as Array<Record<string, unknown>>
    list.push({ [field]: group === "filter" ? value.split(",") : value })
  }
  return values
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ backendId: string }> }) {
  const { backendId } = await params

  const chunk = fakeDb.chunks.find((c) => (c as UniversalQueryChunk).id === backendId) as
    | UniversalQueryChunk
    | undefined
  if (!chunk) {
    return NextResponse.json({ error: `No backend found for id "${backendId}"` }, { status: 404 })
  }

  // Anything past this point can throw for a reason outside our control -
  // a malformed query string, a missing/invalid "$$name" variable
  // (compiler.compile), or Postgres itself rejecting the query - none of
  // that should surface as an uncaught exception.
  try {
    const values = parseQueryValues(request.nextUrl.searchParams)
    console.log("values", values)
    const { sql, params: queryParams } = compiler.compile(chunk, values)
    const result = await getPool().query(sql, queryParams)
    return NextResponse.json(result.rows)
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Request failed" },
      { status: 400 }
    )
  }
}
