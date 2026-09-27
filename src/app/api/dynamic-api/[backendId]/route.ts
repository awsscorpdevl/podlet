import { NextRequest, NextResponse } from "next/server"
import { ChunkV2, CompilerV2 } from "@/lib/compiler/compiler"
import { getChunkAliasSchema } from "@/lib/compiler/table-metadata"
import { applyPermissionGuard, getPermissionSummary, type GuardRawParams } from "@/lib/compiler/permission-guard"
import { getPool } from "@/lib/db/pool"

// One generic dynamic route, no business logic:
//   backendId -> find resource -> pick the named query for this
//   request -> compiler.compile -> one real parameterized query per
//   pipeline entry -> array of row-sets, same order.
// All tokenizing/parsing/codegen logic lives in
// @/lib/compiler/compiler.ts.
//
// Create/read/update/delete/distinct-values on the same table are one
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

// One real column's declared (not introspected) facts - "keyType"
// covers the two cases queries actually care about ("primary" for the
// row identity, "foreign" for a column that points at another
// resource's primary key), "none" otherwise. "backendChunkReference" is
// that other resource's id (see ResourceDefinition.id, e.g.
// "academic-class"), and "backendChunkReferenceField" is the actual
// column on THAT resource this one points at (e.g. "id") - a FK isn't
// necessarily always against a primary key, so the chunk id alone
// doesn't say which of its columns. Both are only meaningful when
// "keyType" is "foreign" - this is what lets a FK column be traced
// back to the fundamental resource (and field) it relates to, without
// re-deriving it from Postgres's own constraint tables every time.
export interface ResourceColumnMetadata {
  column: string
  dataType: string
  keyType: "primary" | "foreign" | "none"
  backendChunkReference?: string
  backendChunkReferenceField?: string
}

// Real-table facts, only meaningful for a "fundamental" resource (one
// real table, one alias) - a "derived" resource like "students" is a
// join across more than one table/alias, so there's no single
// table/alias/column list to declare here.
export interface ResourceTableMetadata {
  table: string
  alias: string
  columns: ResourceColumnMetadata[]
}

export interface ResourceDefinition {
  id: string
  version?: number
  tableType: "derived" | "fundamental"
  metadata?: ResourceTableMetadata
  queries: ResourceQuery[]
}

// Backend chunks (this route's own resource definitions - what used to
// be a hardcoded tempDb array here) now live in orchestration-backend
// instead, via its "backend-chunks" module (see
// orchestration-backend/src/backend-chunks and its
// seed-backend-chunks.ts, which is podlet's own former tempDb content,
// moved). Fetched fresh on every request rather than cached - podlet
// already does the same "find the one I want" lookup it always did,
// just against a fetched list instead of a hardcoded one.
const ORCHESTRATION_BACKEND_URL = process.env.ORCHESTRATION_BACKEND_URL ?? "http://localhost:8001"

async function fetchResource(backendId: string): Promise<ResourceDefinition | undefined> {
  const res = await fetch(`${ORCHESTRATION_BACKEND_URL}/backend-chunks`, { cache: "no-store" })
  if (!res.ok) {
    throw new Error(`orchestration-backend: failed to fetch backend chunks (${res.status})`)
  }
  const body = (await res.json()) as { data: ResourceDefinition[] }
  return body.data.find((resource) => resource.id === backendId)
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

// GET is only ever "meta" now - the resource's own declared "metadata"
// (table/alias/columns, each with dataType/keyType/backendChunkReference
// - see ResourceTableMetadata), returned straight from what
// orchestration-backend already sent back, no query needed. Only ever
// set on a "fundamental" resource; a "derived" one (a join across more
// than one table) has no single table/alias/column list to declare, so
// this is just null for those.
//
// Alongside it, "permissions" - what THIS user can create/delete on the
// chunk as a whole and read/update per field (see PermissionSummary) -
// so a frontend building a create/update form knows which fields to
// even offer up front, rather than only discovering a field is
// unwritable once a create/update request comes back rejected. "userId"
// travels as a query param here (a GET has no JSON body to carry it in,
// unlike every POST requestName) - same "x-user-id" header fallback as
// applyPermissionGuard.
export async function GET(request: NextRequest, { params }: { params: Promise<{ backendId: string }> }) {
  const { backendId } = await params

  const resource = await fetchResource(backendId)
  if (!resource) {
    return NextResponse.json({ error: `No backend found for id "${backendId}"` }, { status: 404 })
  }

  try {
    const permissions = getPermissionSummary(
      backendId,
      request.nextUrl.searchParams.get("userId") ?? undefined,
      request.headers.get("x-user-id")
    )
    return NextResponse.json({ id: resource.id, metadata: resource.metadata ?? null, permissions })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 400 })
  }
}

// The rest (read/create/update/delete/distinct-values) all go through
// this one POST, a JSON body carrying a "requestName" that picks which
// of the resource's own named queries to run (same names as "queries"
// below) instead of the HTTP method or a separate route picking it. For
// "get" and "distinct-values", every guard-relevant value (userId/sort/
// limit/page/filter/field) comes off that same body - see
// GuardRawParams in permission-guard.ts, which is deliberately
// request-transport-agnostic so both requestNames can share it without
// any special-casing. Every other requestName gets the same "*" stub
// systemContext it always did - real guard coverage for delete is
// separate, later work.
export async function POST(request: NextRequest, { params }: { params: Promise<{ backendId: string }> }) {
  const { backendId } = await params

  const resource = await fetchResource(backendId)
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

  // "distinct-values" needs "field" in the body - the field being asked
  // about is the whole point of the request, so it's still a hard 400
  // up front rather than a guard-level drop.
  if (requestName === "distinct-values" && typeof (body as Record<string, unknown>).field !== "string") {
    return NextResponse.json({ error: `Request body must include a "field" string` }, { status: 400 })
  }

  // "update" needs "id" in the body - which row is being written to is
  // never part of the "update" DSL string itself (that's only the
  // partial set of field:value pairs actually changing), same reasoning
  // as "distinct-values"'s "field" above.
  if (requestName === "update" && typeof (body as Record<string, unknown>).id !== "string") {
    return NextResponse.json({ error: `Request body must include an "id" string` }, { status: 400 })
  }

  try {
    const chunk = toChunk(resource, requestName)

    // "get"/"distinct-values"/"create"/"update" all read every guard-
    // relevant value straight off the same JSON body through the one
    // applyPermissionGuard - see GuardRawParams, which doesn't care
    // which requestName sent them (a "create"/"update" body just sends
    // "create"/"update" instead of sort/filter/etc., and the guard
    // branches on that itself). Every other requestName still gets the
    // same "*" stub systemContext it always did - real guard coverage
    // for delete is separate, later work.
    let systemContext: Record<string, unknown>
    switch (requestName) {
      case "get":
      case "distinct-values":
      case "create":
      case "update":
        systemContext = { ...applyPermissionGuard(backendId, body as GuardRawParams, request.headers.get("x-user-id")) }
        break
      default:
        systemContext = { permittedFields: "*", roleCondition: "AC.id = AC.id", ...body }
    }

    const schema = await getChunkAliasSchema(chunk)
    const results = await runChunk(chunk, systemContext, schema)
    return NextResponse.json(results)
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 400 })
  }
}
