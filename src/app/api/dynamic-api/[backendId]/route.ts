import { NextRequest, NextResponse } from "next/server"
import { ChunkV2, CompilerV2 } from "@/lib/compiler/compiler"
import { getChunkAliasOrder, getChunkAliasSchema } from "@/lib/compiler/table-metadata"
import { applyPermissionGuard, type GuardRawParams } from "@/lib/compiler/permission-guard"
import { getPool } from "@/lib/db/pool"

// One generic dynamic route, no business logic:
//   backendId -> find resource -> pick the named query for this
//   request -> compiler.compile -> one real parameterized query per
//   pipeline entry -> array of row-sets, same order.
// All tokenizing/parsing/codegen logic lives in
// @/lib/compiler/compiler.ts.
//
// Create/read/update/delete/unique-values on the same table are one
// unit here (one "resource", one id) rather than separate chunk ids or
// separate routes - each operation is just a differently-named entry in
// that resource's own "queries" list, looked up by "requestName" (GET
// below is the one exception, always "meta"; POST looks up whatever
// "requestName" its body sends). A query's "pipeline" can hold more
// than one entry - e.g. "get" below has the
// actual rows at index 0 and a COUNT(*) at index 1, both compiled from
// the same systemContext and run together, so the response is always
// an array of row-sets: result[0] for the first pipeline entry,
// result[1] for the second, and so on - never a single bare object.

export interface ResourceQuery {
  requestName: string
  pipeline: string[]
}

export interface ResourceDefinition {
  id: string
  version?: number
  tableType: "derived" | "fundamental"
  queries: ResourceQuery[]
}

// Exported so GET/POST below can look up the same resource by id.
export const tempDb: { resources: ResourceDefinition[] } = {
  resources: [
    {
      id: "students",
      version: 1,
      tableType: "derived",
      queries: [
        {
          requestName: "get",
          pipeline: [
            `
VARIABLES(
  permittedFields,
  _roleCondition,
  _academicClassId,
  _fieldFilter,
  _searchCondition,
  _searchTerm,
  _sortBy = "AC.name:asc",
  _limit = 10,
  _offset = 0
),
FROM(AcademicClass AS AC),
LOOKUP(AC.id = Students.academicClassId) AS S,
SELECT({{permittedFields}}),
CONDITION(
  {{_roleCondition}} AND
  {{_fieldFilter}} AND
  {{_searchCondition}}
),
SORTING({{_sortBy}}),
LIMIT({{_limit}}),
OFFSET({{_offset}})
`,
            `
VARIABLES(
  _roleCondition,
  _academicClassId,
  _fieldFilter,
  _searchCondition,
  _searchTerm
),
FROM(AcademicClass AS AC),
LOOKUP(AC.id = Students.academicClassId) AS S,
SELECT(COUNT(*)),
CONDITION(
  {{_roleCondition}} AND
  {{_fieldFilter}} AND
  {{_searchCondition}}
)
`,
          ],
        },
        {
          requestName: "create",
          pipeline: [
            `
CREATE(Students AS S),
VALUES(
  S.id = {{id}},
  S.name = {{name}},
  S.scholarId = {{scholarId}},
  S.academicClassId = {{academicClassId}}
)
`,
          ],
        },
        {
          requestName: "update",
          pipeline: [
            `
UPDATE(Students AS S),
VALUES(
  S.name = {{name}}
),
CONDITION(S.id = {{id}})
`,
          ],
        },
        {
          requestName: "delete",
          pipeline: [
            `
DELETE(Students AS S),
CONDITION(S.id = {{id}})
`,
          ],
        },
        // "?field=" (see permission-guard.ts) picks which single field
        // to fetch DISTINCT values for - validated readable there
        // before it ever reaches "_uniqueField" here. Same row-level
        // filters (_roleCondition/_fieldFilter) as the other queries,
        // so the returned values only ever come from rows this request
        // could otherwise see. Entry 1 is a real COUNT(DISTINCT ...) of
        // the same field.
        {
          requestName: "unique-values",
          pipeline: [
            `
VARIABLES(
  _uniqueField,
  _uniqueSort,
  _roleCondition,
  _fieldFilter,
  _searchCondition,
  _searchTerm,
  _limit = 10,
  _offset = 0
),
FROM(AcademicClass AS AC),
LOOKUP(AC.id = Students.academicClassId) AS S,
SELECT(DISTINCT {{_uniqueField}}),
CONDITION(
  {{_roleCondition}} AND
  {{_fieldFilter}} AND
  {{_searchCondition}}
),
SORTING({{_uniqueSort}}),
LIMIT({{_limit}}),
OFFSET({{_offset}})
`,
            `
VARIABLES(
  _uniqueField,
  _roleCondition,
  _fieldFilter,
  _searchCondition,
  _searchTerm
),
FROM(AcademicClass AS AC),
LOOKUP(AC.id = Students.academicClassId) AS S,
SELECT(COUNT(DISTINCT {{_uniqueField}})),
CONDITION(
  {{_roleCondition}} AND
  {{_fieldFilter}} AND
  {{_searchCondition}}
)
`,
          ],
        },
        // One COLUMNS(...) entry fans out into one result per alias
        // (AC, then S, matching FROM/LOOKUP declaration order) - each
        // alias's real Postgres columns and data types, straight from
        // information_schema via the compiler itself instead of a
        // separate hand-written query (see
        // CodeGenerationV2.generateColumns).
        {
          requestName: "meta",
          pipeline: [
            `
FROM(AcademicClass AS AC),
LOOKUP(AC.id = Students.academicClassId) AS S,
COLUMNS(columnName, dataType)
`,
          ],
        },
      ],
    },
  ],
}

// Wraps one resource's named query pipeline back into the plain
// ChunkV2 shape CompilerV2.compile() already expects - the resource/
// query split is a route-level convenience, not a compiler concept.
export function toChunk(resource: ResourceDefinition, requestName: string): ChunkV2 {
  const query = resource.queries.find((q) => q.requestName === requestName)
  if (!query || query.pipeline.length === 0) {
    throw new Error(`resource "${resource.id}" has no "${requestName}" query`)
  }
  return { id: resource.id, version: resource.version, pipelines: query.pipeline }
}

const compiler = new CompilerV2()

// Compiles the chunk and runs every resulting query in order, wrapping
// each one's rows into the response array - shared by both GET and
// POST below, since neither differs in this part.
export async function runChunk(chunk: ChunkV2, systemContext: Record<string, unknown>, schema: Awaited<ReturnType<typeof getChunkAliasSchema>>) {
  const compiled = compiler.compile({ chunk, systemContext, schema })
  const results: unknown[][] = []
  for (const { sql, params: queryParams } of compiled) {
    const result = await getPool().query(sql, queryParams)
    results.push(result.rows)
  }
  return results
}

// GET is only ever "meta" now (this resource's own real columns/data
// types, grouped by alias via getChunkAliasOrder - a COLUMNS(...) chunk
// fans out into one result per alias rather than one row-set) - no
// params needed, so there's nothing worth a body or a separate route
// for.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ backendId: string }> }) {
  const { backendId } = await params

  const resource = tempDb.resources.find((r) => r.id === backendId)
  if (!resource) {
    return NextResponse.json({ error: `No backend found for id "${backendId}"` }, { status: 404 })
  }

  try {
    const chunk = toChunk(resource, "meta")
    const aliasOrder = getChunkAliasOrder(chunk)
    const results = await runChunk(chunk, {}, {})
    const metadata: Record<string, unknown[]> = {}
    aliasOrder.forEach((alias, index) => {
      metadata[alias] = results[index] ?? []
    })
    return NextResponse.json({ id: chunk.id, metadata })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 400 })
  }
}

// The rest (read/create/update/delete/unique-values) all go through
// this one POST, a JSON body carrying a "requestName" that picks which
// of the resource's own named queries to run (same names as "queries"
// below) instead of the HTTP method or a separate route picking it. For
// "get" and "unique-values", every guard-relevant value (userId/sort/
// limit/page/filter/field) comes off that same body - see
// GuardRawParams in permission-guard.ts, which is deliberately
// request-transport-agnostic so both requestNames can share it without
// any special-casing. Every other requestName gets the same "*" stub
// systemContext it always did - real guard coverage for create/update/
// delete is separate, later work.
export async function POST(request: NextRequest, { params }: { params: Promise<{ backendId: string }> }) {
  const { backendId } = await params

  const resource = tempDb.resources.find((r) => r.id === backendId)
  if (!resource) {
    return NextResponse.json({ error: `No backend found for id "${backendId}"` }, { status: 404 })
  }

  const body = await request.json().catch(() => null)
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Request body must be a JSON object" }, { status: 400 })
  }

  const requestName = (body as Record<string, unknown>).requestName
  if (typeof requestName !== "string") {
    return NextResponse.json({ error: `Request body must include a "requestName" string` }, { status: 400 })
  }

  // "unique-values" needs "field" in the body - the field being asked
  // about is the whole point of the request, so it's still a hard 400
  // up front rather than a guard-level drop.
  if (requestName === "unique-values" && typeof (body as Record<string, unknown>).field !== "string") {
    return NextResponse.json({ error: `Request body must include a "field" string` }, { status: 400 })
  }

  try {
    const chunk = toChunk(resource, requestName)

    // "get" and "unique-values" both read every guard-relevant value
    // (userId/sort/limit/page/filter/field) straight off the same JSON
    // body - see GuardRawParams, which doesn't care which requestName
    // sent them. Every other requestName gets the same "*" stub
    // systemContext it always did.
    const systemContext: Record<string, unknown> =
      requestName === "get" || requestName === "unique-values"
        ? { ...applyPermissionGuard(backendId, body as GuardRawParams, request.headers.get("x-user-id")) }
        : { permittedFields: "*", roleCondition: "AC.id = AC.id", ...body }

    const schema = await getChunkAliasSchema(chunk)
    const results = await runChunk(chunk, systemContext, schema)
    return NextResponse.json(results)
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 400 })
  }
}

