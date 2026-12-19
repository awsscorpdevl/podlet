// Shared between create-record-dialog and foreign-key-picker-dialog -
// both need a chunk's own declared "metadata" (its real columns, each
// with dataType/keyType/backendChunkReference[Field]) to know what
// fields exist and which ones are foreign keys.

export interface ChunkColumnMetadata {
  column: string
  // The table it's a column of (a combined form mixes tables).
  table?: string
  dataType: string
  keyType: "primary" | "foreign" | "none"
  backendChunkReference?: string
  backendChunkReferenceField?: string
  // Server-side hint ("this column is server-managed, e.g. createdAt/
  // updatedAt") - a create/update dialog should skip rendering an input
  // for it entirely rather than show one that can never affect anything.
  ignoreInCreate?: boolean
  ignoreInUpdate?: boolean
  // Distinct from "canRead" (which controls whether the backend even
  // SELECTs this column) - this is purely "don't render it as a visible
  // column," so a value still needed internally (e.g. a primary key)
  // stays in the row data without being shown.
  ignoreInRead?: boolean
  // An enum column's allowed values (dataType "enum") - a form shows a
  // dropdown of them.
  enumValues?: string[]
  // A new row's value when left blank - the create form starts with it.
  defaultValue?: string
}

// What the "demo-user" (see every other requestName in this app) can
// create/delete on this chunk as a whole, and read/update per field -
// mirrors lib/query/request.ts's own PermissionSummary shape, kept as a
// separate copy here rather than importing it since that file is
// server-only (@/lib/query/request).
export interface ChunkFieldPermission {
  field: string
  canRead: boolean
  canUpdate: boolean
}

export interface ChunkPermissions {
  canCreate: boolean
  canDelete: boolean
  fields: ChunkFieldPermission[]
}

// Mirrors route.ts's own BulkCreateDescription - kept as a separate copy
// for the same server-only reason as ChunkPermissions above.
export interface ChunkBulkCreate {
  field: string
  columns: string[]
  requiredColumns: string[]
  maxItems: number
}

// Mirror route.ts's own QueryDescription (and its request/response field
// types) - same server-only reason as ChunkPermissions above.
export interface ChunkRequestField {
  type: string
  required: boolean
  default?: string | number
  itemFields?: Record<string, ChunkRequestField>
  maxItems?: number
}

export interface ChunkResponseField {
  type: "ROW_LIST" | "ROW" | "VALUE" | "VALUE_LIST"
  cast?: "INTEGER" | "NUMBER" | "BOOLEAN" | "TEXT"
  default?: string | number | boolean | null
}

export interface ChunkQueryRequirement {
  chunk: string
  capability: "canCreate" | "canRead" | "canUpdate" | "canDelete"
  fields?: string[]
  allowed: boolean
}

export interface ChunkQueryDescription {
  // Whether the current user may run this request at all.
  allowed: boolean
  requiredCapabilities: string[]
  // Permissions it also needs on other chunks it touches.
  alsoRequires: ChunkQueryRequirement[]
  request: Record<string, ChunkRequestField>
  response: Record<string, ChunkResponseField> | null
}

export interface ChunkMetadata {
  table: string
  alias: string
  columns: ChunkColumnMetadata[]
  permissions?: ChunkPermissions
  // "system" (a platform table, e.g. "User") or "user" (a tenant's own,
  // e.g. "Students") - see orchestration-backend's SYSTEM_TABLES.
  tableType?: "system" | "user"
  // null when the chunk has no "bulk-create" query at all.
  bulkCreate?: ChunkBulkCreate | null
  // Every query that takes rows (bulk-create and any hand-authored one,
  // e.g. students' "create-with-class"), keyed by requestName.
  bulkQueries?: Record<string, ChunkBulkCreate>
  // Every query, keyed by requestName: what to send and what comes back.
  queries?: Record<string, ChunkQueryDescription>
}

// A row's own keys are bare column names now ("name", not "S.name" - the
// route's output shaper strips the alias, see lib/compiler/output-shaper.ts),
// the same names metadata.columns uses - so this maps a row key straight
// to its dataType, for formatCellValue.
export function buildFieldDataTypes(metadata: ChunkMetadata | null | undefined): Record<string, string> {
  if (!metadata) {
    return {}
  }
  return Object.fromEntries(metadata.columns.map((column) => [column.column, column.dataType]))
}

// The other direction: a request's own field references (sortBy,
// clientConditions, distinct-values' "field") still have to be
// "alias.column" - that's what the guard checks readability against and
// what the SQL needs. A key that already carries an alias (the shaper
// keeps one when two joined tables share a column name) is left as is.
export function qualifyField(alias: string | undefined, column: string): string {
  return !alias || column.includes(".") ? column : `${alias}.${column}`
}

// From /api/tables/<name>: the table's columns from the database, the
// caller's permissions from their group role, and its queries.
// The order columns are shown in (tables and forms): "preferred" first, in
// its order, then name-like columns (studentName, className, username...),
// then everything else in table order, with createdAt/updatedAt last.
export function orderColumns<T>(items: T[], nameOf: (item: T) => string, preferred: string[] = []): T[] {
  const rank = (name: string) => {
    const at = preferred.indexOf(name)
    if (at !== -1) return at
    if (name === "createdAt" || name === "updatedAt") return preferred.length + 3
    if (/name$/i.test(name) || /^name/i.test(name)) return preferred.length + 1
    return preferred.length + 2
  }
  // A stable sort keeps table order within each rank.
  return items
    .map((item, index) => ({ item, index, rank: rank(nameOf(item)) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.item)
}

export async function fetchChunkMetadata(backendId: string): Promise<ChunkMetadata | null> {
  const res = await fetch(`/api/tables/${encodeURIComponent(backendId)}`)
  if (res.status === 404) {
    return null
  }
  const body = await res.json()
  if (!res.ok) {
    throw new Error(body?.error ?? "Request failed")
  }
  if (!body.metadata) {
    return null
  }
  return {
    ...body.metadata,
    permissions: body.permissions,
    tableType: body.tableType,
    bulkCreate: body.bulkCreate,
    bulkQueries: body.bulkQueries,
    queries: body.queries,
  }
}

// One form over several tables - e.g. an enrollment together with its
// student. "backendId" is the main table (its primary key says which row
// an update is for); each of "alsoFrom" adds its columns, except its own
// primary key and any name the form already has (createdAt...). The main
// table's foreign keys to those tables are left out - the joined query
// fills them in itself (enrollments.studentId: the new / same student).
// Each field keeps its own table's permissions; creating needs every one
// of the tables' canCreate. Pairs with a query that writes all of them in
// one go (e.g. enrollments.create-with-details / update-with-details).
export async function fetchFormMetadata(backendId: string, alsoFrom: string[] = []): Promise<ChunkMetadata | null> {
  const main = await fetchChunkMetadata(backendId)
  if (!main || alsoFrom.length === 0) return main
  const extras = (await Promise.all(alsoFrom.map((id) => fetchChunkMetadata(id)))).filter(
    (meta): meta is ChunkMetadata => meta !== null
  )

  const columns = main.columns.filter(
    (column) => !(column.keyType === "foreign" && column.backendChunkReference && alsoFrom.includes(column.backendChunkReference))
  )
  const fields = (main.permissions?.fields ?? []).filter((field) => columns.some((column) => column.column === field.field))
  for (const extra of extras) {
    for (const column of extra.columns) {
      if (column.keyType === "primary" || columns.some((existing) => existing.column === column.column)) continue
      columns.push(column)
      const permission = extra.permissions?.fields.find((field) => field.field === column.column)
      if (permission) fields.push(permission)
    }
  }

  const all = [main, ...extras]
  return {
    ...main,
    columns,
    permissions: main.permissions && {
      canCreate: all.every((meta) => meta.permissions?.canCreate !== false),
      canDelete: main.permissions.canDelete,
      fields,
    },
  }
}

// A query's format rules for its text fields (QueryField.pattern) - e.g. a
// mobile number's 10 digits - read from GET /api/q/<id>, so a form can warn
// before sending. The server checks the same rules anyway.
export interface FieldRule {
  pattern: string
  patternMessage?: string
}

export async function fetchFieldRules(queryId: string): Promise<Record<string, FieldRule>> {
  const res = await fetch(`/api/q/${encodeURIComponent(queryId)}`)
  if (!res.ok) return {}
  const body = (await res.json()) as { request?: Record<string, { pattern?: string; patternMessage?: string }> }
  return Object.fromEntries(
    Object.entries(body.request ?? {})
      .filter(([, field]) => field.pattern)
      .map(([key, field]) => [key, { pattern: field.pattern!, patternMessage: field.patternMessage }])
  )
}

// What's wrong with each value that breaks its field's rule (blank values
// are left to "required").
export function checkFieldRules(rules: Record<string, FieldRule>, values: Record<string, string>): Record<string, string> {
  const problems: Record<string, string> = {}
  for (const [field, rule] of Object.entries(rules)) {
    const value = values[field]
    if (value === undefined || value === "") continue
    let ok = true
    try {
      ok = new RegExp(`^(?:${rule.pattern})$`).test(value)
    } catch {
      continue
    }
    if (!ok) problems[field] = rule.patternMessage ?? `${field} isn't in the expected format.`
  }
  return problems
}
