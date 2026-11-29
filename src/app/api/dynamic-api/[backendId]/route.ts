import { cookies } from "next/headers"
import { NextRequest, NextResponse } from "next/server"
import {
  RowListValidationError,
  applyInputTypeGuard,
  effectiveMaxItems,
  getPermissionSummary,
  meetsCapabilities,
  meetsRequirement,
  type FieldDefinition,
  type FieldType,
  type PermissionRecord,
  type QueryRequirement,
} from "@/lib/compiler/permission-guard"
import { compileRawSql } from "@/lib/compiler/raw-sql-compiler"
import { shapeOutput, type OutputField } from "@/lib/compiler/output-shaper"
import { getPool } from "@/lib/db/pool"
import type { PoolClient } from "pg"
import { readRolePrivileges, resolveAppUserRole, runAsAppUser } from "@/lib/rbac/as-group-role"
import { GroupRoleError } from "@/lib/rbac/group-roles"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"

// This route no longer runs anything through the DSL compiler
// (lib/compiler/compiler.ts's ChunkV2/CompilerV2) - every query now
// carries its own "rawPipeline" (see raw-sql-compiler.ts), compiled and
// run directly as plain Postgres SQL. compiler.ts itself is left in
// place (not deleted) since lib/compiler/table-metadata.ts and other
// code still reference its types, but nothing in this file imports or
// calls it anymore.

// One generic dynamic route, no business logic:
//   backendId -> find resource -> pick the named query for this
//   request -> compileRawSql -> one real parameterized query per
//   "rawPipeline" entry -> array of row-sets, same order.
// All placeholder-substitution logic lives in
// @/lib/compiler/raw-sql-compiler.ts.
//
// Create/read/update/delete/distinct-values on the same table are one
// unit here (one "resource", one id) rather than separate chunk ids or
// separate routes - each operation is just a differently-named entry in
// that resource's own "queries" list, looked up by "requestName" (GET
// below is the one exception, always "meta"; POST looks up whatever
// "requestName" its body sends). A query's "rawPipeline" can hold more
// than one entry - e.g. "get" below has the
// actual rows at index 0 and a COUNT(*) at index 1, both compiled from
// the same systemContext and run together, so the response is always
// an array of row-sets: result[0] for the first entry,
// result[1] for the second, and so on - never a single bare object.

export interface ResourceQuery {
  requestName: string
  // Only ever filled in for "get" right now - see FieldDefinition's own
  // comment. Absent (not an empty object) on every other requestName
  // means "not designed yet," not "takes nothing."
  inputType?: Record<string, FieldDefinition>
  // Still being designed (see notes.md's own "branching of chunks or
  // add more queries to chunk under different name") - loosely typed
  // for now rather than a locked-down union, since the valid set of
  // values isn't settled yet. "default" and "derived" are the two
  // values in use so far; absent entirely means not decided either way
  // (same "absent, not empty" convention as inputType above).
  queryType?: string
  // The coarse, whole-operation capability(ies) this query needs,
  // declared by the query itself rather than guessed from its own
  // "requestName" - see permission-guard.ts's own applyInputTypeGuard.
  // A fixed, CRUD-shaped vocabulary (not an open-ended name per query),
  // matching this file's own canCreate/canUpdate/canDelete naming:
  // "canCreate"/"canDelete" resolve against the chunk's own canCreate/
  // canDelete; "canRead"/"canUpdate" are reserved (this system's own
  // read/update permissions are inherently per-field -
  // metadata.columns[]'s own canRead/canUpdate, see
  // ResourceColumnMetadata - so there's no coarse, whole-chunk check for
  // either yet); "none" declares plainly that this query needs no coarse
  // capability at all, same as omitting the field, but says so on
  // purpose rather than by omission. Lets a new derived query (e.g. one
  // that both creates and deletes rows) declare what it needs without
  // the guard having to recognize its requestName. Absent entirely falls
  // back to the guard's own old by-name defaults ("canCreate" for
  // requestName "create", "canDelete" for requestName "delete", nothing
  // for anything else) - every already-synced chunk's generated create/
  // delete queries predate this field.
  requiredCapabilities?: ("canCreate" | "canRead" | "canUpdate" | "canDelete" | "none")[]
  // Permissions this query needs on OTHER chunks it touches - e.g.
  // students' "create-with-class" also inserts StudentClass rows, so it
  // needs canCreate on "student-class" too. Each is checked against the
  // caller's own record on that chunk before any SQL runs; see
  // permission-guard.ts's QueryRequirement.
  alsoRequires?: QueryRequirement[]
  // A hand-written raw-SQL query, one entry per round-trip to the DB -
  // see raw-sql-compiler.ts's own comment for the "{{name}}" placeholder
  // syntax. This is the only way a query actually runs now (the DSL
  // compiler, lib/compiler/compiler.ts, is no longer wired into this
  // route at all - see this file's own top-of-file comment). Optional
  // only at the type level; a query with no "rawPipeline" simply can't
  // be run (see the POST handler below).
  rawPipeline?: string[]
  // What the response looks like - see output-shaper.ts. Absent: the raw
  // result sets go back as-is (one array of rows per rawPipeline entry).
  outputType?: Record<string, OutputField>
  // Mirrors orchestration-backend's own BackendChunkQueryDto.customized -
  // set once a query (default or derived) has been hand-edited through
  // its own admin UI (orchestration-web-client's EditQueryDialog, PATCH
  // /backend-chunks/:id/queries/:requestName). Purely informational here
  // - this route doesn't read it, it only exists so a live-fetched
  // ResourceDefinition's own shape round-trips through this type without
  // a cast. See BackendChunkSyncService.syncFundamentalChunk for what it
  // actually changes server-side (a table-shape resync leaves a
  // customized query alone instead of regenerating it).
  customized?: boolean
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
  // The chunk's own authored word on this column's permission, meant
  // to win over whatever the per-user PermissionRecord says (see
  // permission-guard.ts's own FieldPermission) when the two contradict -
  // some things are decided at the architecture level (this column is
  // always/never readable, full stop) and can't be expressed as a per-
  // user grant/deny. Only the properties actually set here override;
  // an unset one still falls through to the normal per-user lookup.
  // Declared once on the column (not per-query/per-requestName) since
  // it's a fact about the column itself, not about any one request
  // shape. STRUCTURE ONLY for now - applyInputTypeGuard doesn't read
  // this yet; the actual override-vs-PermissionRecord comparison is
  // deliberately a later step.
  canRead: boolean | null
  canUpdate: boolean | null
  // Frontend-only hints, not read by the permission guard (a column's
  // own actionBeforeSetValue, e.g. SET_SYSTEM_CURRENT_TIMESTAMPZ/
  // DROP_USER_VALUE on its create/update query inputType, is what
  // actually makes the server ignore a client-sent value) - these just
  // tell a create/update dialog not to bother rendering an input for a
  // column the server is going to override or drop anyway, e.g.
  // "createdAt"/"updatedAt".
  ignoreInCreate?: boolean
  ignoreInUpdate?: boolean
  // Also frontend-only, also not read by the permission guard - distinct
  // from "canRead" (which actually controls whether the SELECT returns
  // this column's data at all, server-side). This only tells a table/
  // list UI not to render the column as a visible one - the value still
  // comes back in every row, since something still needs it (e.g. a
  // primary key used to build an update request or scope a nested
  // table), it's just not shown as its own column.
  ignoreInRead?: boolean
}

// Real-table facts, only meaningful for a "fundamental" resource (one
// real table, one alias) - a "derived" resource like "students" is a
// join across more than one table/alias, so there's no single
// table/alias/column list to declare here.
export interface ResourceTableMetadata {
  table: string
  alias: string
  canCreate: boolean | null;
  canDelete: boolean | null;
  columns: ResourceColumnMetadata[]
}

export interface ResourceDefinition {
  id: string
  version?: number
  // "system" - one of the platform's own tables (e.g. "User",
  // "RoleAssignment"); "user" - everything else, e.g. "Students". See
  // orchestration-backend's BackendChunkSyncService.SYSTEM_TABLES.
  tableType: "system" | "user"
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

// Every resource definition in one fetch - the one this request is about,
// plus any other chunk a query's alsoRequires names.
async function fetchAllResources(): Promise<ResourceDefinition[]> {
  const res = await fetch(`${ORCHESTRATION_BACKEND_URL}/backend-chunks`, { cache: "no-store" })
  if (!res.ok) {
    throw new Error(`orchestration-backend: failed to fetch backend chunks (${res.status})`)
  }
  const body = (await res.json()) as { data: ResourceDefinition[] }
  return body.data
}

// The caller's PermissionRecord on one chunk, for the guard.
//   - Owner: none - the guard lets an owner do everything (chunk-level
//     overrides still win), and their SQL runs as the app's own DB user.
//   - Member: built from their group role's real Postgres privileges on the
//     chunk's table (see readRolePrivileges) - so the guard asks for exactly
//     the columns the role may read (permittedFields) and refuses a write
//     early with a clear message. A member with no group role for the table
//     gets none, which the guard refuses (fail closed).
// The member's SQL then runs AS that role (runMemberPipeline below), so
// Postgres also applies its row rules - the guard can't see those.
type RecordLoader = (chunkId: string) => Promise<{ resource: ResourceDefinition | undefined; record: PermissionRecord | undefined }>

function createRecordLoader(resources: ResourceDefinition[], session: { userId: string; isOwner: boolean }): RecordLoader {
  const cache = new Map<string, ReturnType<RecordLoader>>()
  return (chunkId) => {
    let pending = cache.get(chunkId)
    if (!pending) {
      const resource = resources.find((r) => r.id === chunkId)
      pending = (async () => ({
        resource,
        record: resource?.metadata && !session.isOwner ? await memberRecord(chunkId, resource.metadata, session.userId) : undefined,
      }))()
      cache.set(chunkId, pending)
    }
    return pending
  }
}

async function memberRecord(
  chunkId: string,
  metadata: ResourceTableMetadata,
  userId: string
): Promise<PermissionRecord | undefined> {
  const resolved = await resolveAppUserRole(userId, metadata.table)
  if (!resolved) {
    return undefined
  }
  const privileges = await readRolePrivileges(
    resolved.roleName,
    metadata.table,
    metadata.columns.map((column) => column.column)
  )
  return {
    chunkId,
    userId,
    canCreate: privileges.canCreate,
    canDelete: privileges.canDelete,
    fields: Object.entries(privileges.columns).map(([column, flags]) => ({ field: `${metadata.alias}.${column}`, ...flags })),
  }
}

// Each of a query's alsoRequires, and whether the caller meets it. A chunk
// that doesn't exist (or has no table metadata) is never met - fail closed,
// a renamed/removed chunk shouldn't quietly stop being checked.
async function evaluateAlsoRequires(
  query: ResourceQuery | undefined,
  loadRecord: RecordLoader,
  isOwner: boolean
): Promise<(QueryRequirement & { allowed: boolean })[]> {
  return Promise.all(
    (query?.alsoRequires ?? []).map(async (requirement) => {
      const { resource, record } = await loadRecord(requirement.chunk)
      const allowed = Boolean(resource?.metadata) && meetsRequirement(requirement, resource!.metadata, record, isOwner)
      return { ...requirement, allowed }
    })
  )
}

// The one place in this route that resolves WHO is calling - every
// permission-relevant value this route used to trust off the request
// itself (an "x-user-id" header, a "userId" body/query field) was
// client-supplied and therefore spoofable; this is the real session
// cookie, same lookup every protected page already does. Returns the
// session's own "userId" (the real DB user id - see auth-service.ts's
// own "createSession({ userId: user.id, ... })") and "isOwner" (the
// same session's own "userAccountType", captured at signin), not
// anything the caller sent - applyInputTypeGuard/getPermissionSummary
// act as exactly this user, never whoever a request body claims to be.
async function requireSession(): Promise<{ userId: string; isOwner: boolean } | null> {
  const cookieStore = await cookies()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value
  if (!sessionId) {
    return null
  }
  const session = await getSession(sessionId).catch((error) => {
    if (error instanceof SessionStoreUnavailableError) return null
    throw error
  })
  if (!session) {
    return null
  }
  return { userId: session.userId, isOwner: session.userAccountType === "owner" }
}

// Compiles and runs every entry of a query's own "rawPipeline" in order,
// wrapping each one's rows into the response array. "db" is what runs them:
// the pool for an owner, or a member's role-switched transaction (see
// runPipelineFor).
export async function runRawPipeline(
  rawPipeline: string[],
  inputType: Record<string, FieldDefinition> | undefined,
  systemContext: Record<string, unknown>,
  db: Pick<PoolClient, "query"> = getPool()
) {
  const results: unknown[][] = []
  for (const sqlTemplate of rawPipeline) {
    const { sql, params } = compileRawSql(sqlTemplate, inputType, systemContext)
      console.log("runChunk SQL", sql, "params", params)
    const result = await db.query(sql, params)
    results.push(result.rows)
  }
  return results
}

// Runs an already-guarded pipeline the way the caller is allowed to:
//   - owner: straight on the pool, as the app's own DB user (as before);
//   - member: inside their group role -
//       BEGIN; SET LOCAL ROLE <role>; set_config('app.user_id', <key>, true);
//       ...every rawPipeline entry...; COMMIT;
//     so Postgres applies the role's column permissions AND row rules, and
//     every entry runs in that one transaction (all or nothing).
async function runPipelineFor(
  session: { userId: string; isOwner: boolean },
  table: string | undefined,
  query: ResourceQuery & { rawPipeline: string[] },
  systemContext: Record<string, unknown>
) {
  if (session.isOwner) {
    console.log(`[as-group-role] ${query.requestName}: owner - runs as the app's DB user, no role switch`)
    return runRawPipeline(query.rawPipeline, query.inputType, systemContext)
  }
  if (!table) {
    // A chunk with no single table has no group role to run as.
    throw new GroupRoleError("This resource can only be used by the account owner.", 403)
  }
  return runAsAppUser(session.userId, table, (client) =>
    runRawPipeline(query.rawPipeline, query.inputType, systemContext, client)
  )
}

// What a bulk-upload UI needs to know about this resource's own
// "bulk-create" query, read straight off its "ROW_LIST" entry: which body
// field carries the rows, the columns a sheet must have (every itemField
// the client actually supplies - one with an actionBeforeSetValue, e.g.
// "createdAt", is server-set, so it's left out), and the row cap the
// guard will enforce. null when the resource has no such query.
export interface BulkCreateDescription {
  field: string
  columns: string[]
  // The subset of "columns" a row must fill in (itemFields marked
  // "required") - any other column may be left blank.
  requiredColumns: string[]
  maxItems: number
}

function describeBulkQuery(query: ResourceQuery | undefined): BulkCreateDescription | null {
  const entry = Object.entries(query?.inputType ?? {}).find(([, definition]) => definition.type === "ROW_LIST")
  if (!entry) {
    return null
  }
  const [field, definition] = entry
  const clientFields = Object.entries(definition.itemFields ?? {}).filter(
    ([, itemDefinition]) => !itemDefinition.actionBeforeSetValue
  )
  const columns = clientFields.map(([key]) => key)
  const requiredColumns = clientFields.filter(([, itemDefinition]) => itemDefinition.required).map(([key]) => key)
  return columns.length > 0 ? { field, columns, requiredColumns, maxItems: effectiveMaxItems(definition) } : null
}

// Every query of this resource that takes a "ROW_LIST" (bulk-create, and
// any hand-authored one like students' "create-with-class"), keyed by
// requestName - so an Excel upload page can build its template for
// whichever of them it's for.
function describeBulkQueries(resource: ResourceDefinition): Record<string, BulkCreateDescription> {
  const described: Record<string, BulkCreateDescription> = {}
  for (const query of resource.queries) {
    const description = describeBulkQuery(query)
    if (description) {
      described[query.requestName] = description
    }
  }
  return described
}

// One request body field a client may send - "system" fields and ones the
// server always overrides (actionBeforeSetValue, e.g. "createdAt") are left
// out, since sending them changes nothing.
export interface RequestFieldDescription {
  type: FieldType
  required: boolean
  default?: string | number
  // ROW_LIST only: one row's own fields, and the row cap the guard enforces.
  itemFields?: Record<string, RequestFieldDescription>
  maxItems?: number
}

// One response key, from the query's own outputType - "from"/"column" (which
// result set and column the SQL fills it from) are internal, so left out.
export interface ResponseFieldDescription {
  type: OutputField["type"]
  cast?: OutputField["cast"]
  default?: OutputField["default"]
}

// What a frontend needs to build the UI for one requestName ("get",
// "create", "update", "delete", "bulk-create", "create-with-class", ...):
// what to send, and what comes back. "response" is null for a query with no
// outputType (its raw result sets come back as-is). "allowed" is whether
// THIS user may run it at all - its own chunk's coarse capabilities plus
// every alsoRequires entry (each with its own "allowed"); per-field checks
// still happen on the request itself, since they depend on what's sent.
export interface QueryDescription {
  allowed: boolean
  requiredCapabilities: NonNullable<ResourceQuery["requiredCapabilities"]>
  alsoRequires: (QueryRequirement & { allowed: boolean })[]
  request: Record<string, RequestFieldDescription>
  response: Record<string, ResponseFieldDescription> | null
}

function describeRequestFields(
  inputType: Record<string, FieldDefinition> | undefined
): Record<string, RequestFieldDescription> {
  const described: Record<string, RequestFieldDescription> = {}
  for (const [key, definition] of Object.entries(inputType ?? {})) {
    if (definition.source !== "client" || definition.actionBeforeSetValue) {
      continue
    }
    described[key] = {
      type: definition.type,
      required: Boolean(definition.required),
      ...(definition.default !== undefined && { default: definition.default }),
      ...(definition.type === "ROW_LIST" && {
        itemFields: describeRequestFields(definition.itemFields),
        maxItems: effectiveMaxItems(definition),
      }),
    }
  }
  return described
}

async function describeQueries(
  resource: ResourceDefinition,
  record: PermissionRecord | undefined,
  loadRecord: RecordLoader,
  isOwner: boolean
): Promise<Record<string, QueryDescription>> {
  const described: Record<string, QueryDescription> = {}
  for (const query of resource.queries) {
    const alsoRequires = await evaluateAlsoRequires(query, loadRecord, isOwner)
    described[query.requestName] = {
      allowed:
        meetsCapabilities(query.requestName, query.requiredCapabilities, resource.metadata, record, isOwner) &&
        alsoRequires.every((requirement) => requirement.allowed),
      requiredCapabilities: query.requiredCapabilities ?? [],
      alsoRequires,
      request: describeRequestFields(query.inputType),
      response: query.outputType
        ? Object.fromEntries(
            Object.entries(query.outputType).map(([key, field]) => [
              key,
              {
                type: field.type,
                ...(field.cast && { cast: field.cast }),
                ...(field.default !== undefined && { default: field.default }),
              },
            ])
          )
        : null,
    }
  }
  return described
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
// comes from the caller's own session now (requireUserId), not a query
// param - unauthenticated requests never reach getPermissionSummary at
// all.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ backendId: string }> }) {
  const { backendId } = await params

  const resources = await fetchAllResources()
  const resource = resources.find((r) => r.id === backendId)
  if (!resource) {
    return NextResponse.json({ error: `No backend found for id "${backendId}"` }, { status: 404 })
  }

  const session = await requireSession()
  console.log("GET /api/dynamic-api/:backendId session", session)
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const loadRecord = createRecordLoader(resources, session)
    const { record } = await loadRecord(backendId)
    const permissions = getPermissionSummary(backendId, session.userId, session.isOwner, resource.metadata, record)
    return NextResponse.json({
      id: resource.id,
      tableType: resource.tableType,
      metadata: resource.metadata ?? null,
      permissions,
      bulkCreate: describeBulkQuery(resource.queries.find((q) => q.requestName === "bulk-create")),
      bulkQueries: describeBulkQueries(resource),
      queries: await describeQueries(resource, record, loadRecord, session.isOwner),
    })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 400 })
  }
}

// The rest (read/create/update/delete/distinct-values) all go through
// this one POST, a JSON body carrying a "requestName" that picks which
// of the resource's own named queries to run (same names as "queries"
// below) instead of the HTTP method or a separate route picking it.
// Every guard-relevant value comes straight off that same body, read
// by applyInputTypeGuard according to this query's own declared
// "inputType" - see permission-guard.ts. "userId" is the one exception
// - it comes from the caller's own session (requireUserId), never the
// body, so a request can't act as anyone but whoever is actually
// signed in.
export async function POST(request: NextRequest, { params }: { params: Promise<{ backendId: string }> }) {
  const { backendId } = await params

  const resources = await fetchAllResources()
  const resource = resources.find((r) => r.id === backendId)
  if (!resource) {
    return NextResponse.json({ error: `No backend found for id "${backendId}"` }, { status: 404 })
  }

  const session = await requireSession()
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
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
  // never one of "update"'s own writable fields (that's only the
  // partial set of field:value pairs actually changing), same reasoning
  // as "distinct-values"'s "field" above.
  if (requestName === "update" && typeof (body as Record<string, unknown>).id !== "string") {
    return NextResponse.json({ error: `Request body must include an "id" string` }, { status: 400 })
  }

  try {
    const query = resource.queries.find((q) => q.requestName === requestName)

    // Every requestName goes through applyInputTypeGuard now, driven
    // entirely by this query's own declared "inputType" - no DSL
    // strings, no requestName-shaped guard logic left here. A query
    // with no inputType gets back an empty systemContext, so its own
    // "rawPipeline"'s required "{{name}}"s fail loudly at compile time
    // instead of silently running with the wrong data.
    const loadRecord = createRecordLoader(resources, session)
    const { record } = await loadRecord(backendId)

    // Permissions on the OTHER chunks this query touches (alsoRequires) -
    // checked before anything runs, so a request that would also write a
    // table the user can't is refused whole, with nothing saved.
    for (const requirement of await evaluateAlsoRequires(query, loadRecord, session.isOwner)) {
      if (!requirement.allowed) {
        const fields = requirement.fields?.length ? ` (fields: ${requirement.fields.join(", ")})` : ""
        throw new Error(
          `permission guard: user "${session.userId}" lacks "${requirement.capability}" on chunk "${requirement.chunk}"${fields}, which requestName "${requestName}" on chunk "${backendId}" also needs`
        )
      }
    }

    const systemContext = applyInputTypeGuard(
      backendId,
      requestName,
      query?.inputType,
      body as Record<string, unknown>,
      session.userId,
      session.isOwner,
      resource.metadata,
      record,
      query?.requiredCapabilities
    )

    // Every query runs through "rawPipeline" now - see this file's own
    // top-of-file comment. A query with none can't be run at all.
    if (!query?.rawPipeline) {
      throw new Error(`resource "${resource.id}" has no "${requestName}" rawPipeline query`)
    }
    // The guard above has checked the chunk-level rules (capabilities,
    // per-field read/update, alsoRequires, inputType); now the SQL itself
    // runs - for a member, inside their group role (row rules apply).
    const results = await runPipelineFor(session, resource.metadata?.table, { ...query, rawPipeline: query.rawPipeline }, systemContext)
    return NextResponse.json(
      query.outputType ? shapeOutput(query.outputType, results, `${backendId}/${requestName}`) : results
    )
  } catch (error) {
    // A "ROW_LIST" (bulk create) with bad rows - every problem found, not
    // just the first, so an upload preview can highlight each one.
    if (error instanceof RowListValidationError) {
      return NextResponse.json({ error: error.message, field: error.field, rowErrors: error.rowErrors }, { status: 422 })
    }
    // No group role for this member, or a chunk only the owner can use.
    if (error instanceof GroupRoleError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    // A value Postgres couldn't store as its column's own type - its raw
    // message ('date/time field value out of range: "26-01-2022"') says
    // which value but not what to do about it.
    const pgCode = (error as { code?: unknown })?.code
    const pgMessage = error instanceof Error ? error.message : ""
    // The member's group role refused it inside Postgres: a privilege the
    // role lacks (e.g. on a table the SQL also touches), or a row rule
    // ("new row violates row-level security policy").
    if (pgCode === "42501") {
      return NextResponse.json(
        {
          error: /row-level security/i.test(pgMessage)
            ? "Your role's row rules don't allow this row."
            : `Your role isn't allowed to do this (${pgMessage}).`,
        },
        { status: 403 }
      )
    }
    if (pgCode === "22007" || pgCode === "22008") {
      return NextResponse.json(
        { error: `A date or time isn't in a format the database accepts (${pgMessage}). Use YYYY-MM-DD, e.g. 2022-01-26.` },
        { status: 400 }
      )
    }
    // A UNIQUE rule (single-column, or a composite "unique together" one)
    // broken - Postgres's own "detail" names the columns and values, e.g.
    // 'Key ("studentId", "academicClassId")=(STU00001, AC00001) already exists.'
    if (pgCode === "23505") {
      const detail = (error as { detail?: unknown }).detail
      return NextResponse.json(
        {
          error: `That would create a duplicate${typeof detail === "string" ? `: ${detail.replace(/^Key /, "")}` : "."} Each of those values (or combinations) may appear only once.`,
        },
        { status: 409 }
      )
    }
    // A reference to a row that doesn't exist (e.g. an academicClassId no
    // class has) - Postgres's "detail" names the column and value, e.g.
    // 'Key (academicClassId)=(NOPE) is not present in table "AcademicClasses".'
    if (pgCode === "23503") {
      const detail = (error as { detail?: unknown }).detail
      return NextResponse.json(
        {
          error: `That refers to something that doesn't exist${typeof detail === "string" ? `: ${detail.replace(/^Key /, "")}` : "."}`,
        },
        { status: 409 }
      )
    }
    if (pgCode === "22P02") {
      return NextResponse.json({ error: `A value doesn't match its column's type (${pgMessage}).` }, { status: 400 })
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed" }, { status: 400 })
  }
}
