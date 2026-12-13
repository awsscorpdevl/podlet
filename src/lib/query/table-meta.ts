import { getPool } from "@/lib/db/pool"
import { createAllowed, hiddenColumns, isBlockedTable, readOnlyColumns } from "./protected-tables"
import { readRolePrivileges, resolveUserRole } from "@/lib/rbac/as-group-role"
import { fetchAllQueries } from "./definitions"
import type { Caller } from "./run"
import type { BackendQuery, QueryField } from "./types"

// What a table page needs to know about one table, for one caller - built
// from the database (columns, keys, what the caller's role may do) and the
// table's queries (which fields a form offers, the bulk uploads). Same
// shape the pages used to read off a backend chunk, so they only switch
// where they fetch it from.
//
// "name" is the queries' id prefix: "students" for students.get etc.

export interface TableColumn {
  column: string
  // The table it's a column of (a combined form mixes tables).
  table: string
  dataType: string
  keyType: "primary" | "foreign" | "none"
  backendChunkReference?: string
  backendChunkReferenceField?: string
  ignoreInCreate?: boolean
  ignoreInUpdate?: boolean
  // Not shown as a list column - ids (primary and foreign keys) mean
  // nothing to a reader. The rows still carry them (delete, edit and the
  // pickers need them).
  ignoreInRead?: boolean
  // An enum column's allowed values, in order (dataType is then "enum").
  enumValues?: string[]
  // What a new row gets when the value is left blank (from the table's
  // create query), for the create form to start with.
  defaultValue?: string
}

interface BulkDescription {
  field: string
  columns: string[]
  requiredColumns: string[]
  maxItems: number
}

interface QueryInfo {
  allowed: boolean
  requiredCapabilities: string[]
  alsoRequires: never[]
  request: Record<string, { type: string; required: boolean; default?: string | number }>
  response: BackendQuery["response"]
}

export interface TableMeta {
  id: string
  tableType: "system" | "user"
  metadata: { table: string; alias: string; columns: TableColumn[] }
  permissions: {
    canCreate: boolean
    canDelete: boolean
    fields: { field: string; canRead: boolean; canUpdate: boolean }[]
  }
  bulkCreate: BulkDescription | null
  bulkQueries: Record<string, BulkDescription>
  queries: Record<string, QueryInfo>
}

/** "AcademicClass" -> "academic-class" (same as orchestration's query ids). */
export function toKebabCase(tableName: string): string {
  return tableName
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .toLowerCase()
}

/** null when no query has this name as its prefix. */
export async function describeTable(name: string, caller: Caller): Promise<TableMeta | null> {
  const queries = (await fetchAllQueries()).filter((query) => query.id.startsWith(`${name}.`))
  const main = queries.find((query) => query.id === `${name}.get`) ?? queries[0]
  if (!main) return null
  const tableField = Object.values(main.request).find((field) => field.table)
  const table = main.sourceTable ?? tableField?.table
  if (!table) return null
  const alias = tableField?.alias ?? table

  // Sign-in tables: OTPs / reset tokens don't exist here, User loses its
  // hidden columns (see protected-tables.ts).
  if (isBlockedTable(table)) return null
  const hidden = hiddenColumns(table)
  const columns = (await readColumns(table)).filter((column) => !hidden.includes(column.column))
  if (columns.length === 0) return null
  const readOnly = readOnlyColumns(table)
  for (const column of columns) {
    if (readOnly.includes(column.column)) column.ignoreInUpdate = true
    if (!createAllowed(table)) column.ignoreInCreate = true
  }

  const byOp = new Map(queries.map((query) => [query.id.slice(name.length + 1), query]))
  const createFields = clientFieldNames(byOp.get("create"))
  const updateFields = clientFieldNames(byOp.get("update"))
  // A form offers a column only if its query takes it from the client
  // (generated ids and timestamps are filled by the database / podlet).
  const createRequest = byOp.get("create")?.request ?? {}
  for (const column of columns) {
    const createDefault = createRequest[column.column]?.default
    if (createDefault !== undefined) column.defaultValue = String(createDefault)
    if (createFields && !createFields.has(column.column)) column.ignoreInCreate = true
    if (!updateFields || !updateFields.has(column.column) || readOnly.includes(column.column)) column.ignoreInUpdate = true
  }

  // What the caller's role may do on this table (the owner: everything).
  const columnNames = columns.map((column) => column.column)
  let role: string | null = null
  let privileges: Awaited<ReturnType<typeof readRolePrivileges>> | null = null
  if (!caller.isOwner) {
    role = (await resolveUserRole(caller.userId, table, caller.activeRole ?? null))?.roleName ?? null
    privileges = role ? await readRolePrivileges(role, table, columnNames) : null
  }
  const permissions = caller.isOwner
    ? {
        canCreate: createAllowed(table),
        canDelete: true,
        fields: columnNames.map((field) => ({ field, canRead: true, canUpdate: !readOnly.includes(field) })),
      }
    : {
        canCreate: createAllowed(table) && (privileges?.canCreate ?? false),
        canDelete: privileges?.canDelete ?? false,
        fields: columnNames.map((field) => ({
          field,
          canRead: privileges?.columns[field]?.canRead ?? false,
          canUpdate: !readOnly.includes(field) && (privileges?.columns[field]?.canUpdate ?? false),
        })),
      }

  const bulkQueries: Record<string, BulkDescription> = {}
  const described: Record<string, QueryInfo> = {}
  for (const [op, query] of byOp) {
    const bulk = describeBulk(query)
    if (bulk) bulkQueries[op] = bulk
    const mayCall = query.access === "public" || caller.isOwner || (query.access === "member" && role !== null)
    described[op] = {
      // Who may call it, and the obvious write a member's role must allow;
      // anything finer is the database's to refuse when it runs.
      allowed:
        mayCall &&
        (caller.isOwner ||
          (op.includes("create")
            ? permissions.canCreate
            : op.includes("delete")
              ? permissions.canDelete
              : op.includes("update")
                ? permissions.fields.some((field) => field.canUpdate)
                : true)),
      requiredCapabilities: [],
      alsoRequires: [],
      request: Object.fromEntries(
        Object.entries(query.request)
          .filter(([, field]) => field.source === "client")
          .map(([key, field]) => [
            key,
            {
              type: field.type,
              required: Boolean(field.required),
              ...(field.default !== undefined ? { default: field.default as string | number } : {}),
            },
          ])
      ),
      response: query.response,
    }
  }

  return {
    id: name,
    tableType: main.access === "owner" ? "system" : "user",
    metadata: { table, alias, columns },
    permissions,
    bulkCreate: bulkQueries["bulk-create"] ?? null,
    bulkQueries,
    queries: described,
  }
}

function clientFieldNames(query: BackendQuery | undefined): Set<string> | null {
  if (!query) return null
  return new Set(
    Object.entries(query.request)
      .filter(([, field]) => field.source === "client")
      .map(([key]) => key)
  )
}

// A query that takes rows: which body field, the sheet's columns (the
// client-sent item fields) and the row cap.
function describeBulk(query: BackendQuery): BulkDescription | null {
  const entry = Object.entries(query.request).find(([, field]) => field.type === "ROW_LIST")
  if (!entry) return null
  const [field, definition] = entry as [string, QueryField]
  const items = Object.entries(definition.itemFields ?? {}).filter(([, item]) => item.source === "client")
  if (items.length === 0) return null
  return {
    field,
    columns: items.map(([key]) => key),
    requiredColumns: items.filter(([, item]) => item.required).map(([key]) => key),
    maxItems: Math.min(definition.maxItems ?? 500, 5000),
  }
}

// Columns in table order, with their type and keys, from the catalog.
async function readColumns(table: string): Promise<TableColumn[]> {
  const result = await getPool().query<{
    name: string
    data_type: string
    is_primary: boolean
    ref_table: string | null
    ref_column: string | null
    enum_values: string[] | null
  }>(
    `SELECT a.attname::text AS name,
            c.data_type::text AS data_type,
            (SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
               FROM pg_enum e WHERE e.enumtypid = a.atttypid) AS enum_values,
            EXISTS (
              SELECT 1 FROM pg_constraint p
               WHERE p.conrelid = a.attrelid AND p.contype = 'p' AND a.attnum = ANY(p.conkey)
            ) AS is_primary,
            fk.ref_table, fk.ref_column
       FROM pg_attribute a
       JOIN information_schema.columns c
         ON c.table_schema = 'public' AND c.table_name = $1 AND c.column_name = a.attname
       LEFT JOIN LATERAL (
         SELECT rt.relname::text AS ref_table, ra.attname::text AS ref_column
           FROM pg_constraint f
           JOIN pg_class rt ON rt.oid = f.confrelid
           JOIN pg_attribute ra ON ra.attrelid = f.confrelid AND ra.attnum = f.confkey[1]
          WHERE f.conrelid = a.attrelid AND f.contype = 'f'
            AND array_length(f.conkey, 1) = 1 AND f.conkey[1] = a.attnum
          LIMIT 1
       ) fk ON true
      WHERE a.attrelid = to_regclass(format('public.%I', $1::text))
        AND a.attnum > 0 AND NOT a.attisdropped
      ORDER BY a.attnum`,
    [table]
  )
  return result.rows.map((row) => ({
    column: row.name,
    table,
    dataType: row.enum_values ? "enum" : row.data_type,
    ...(row.enum_values ? { enumValues: row.enum_values } : {}),
    keyType: row.is_primary ? "primary" : row.ref_table ? "foreign" : "none",
    ...(row.is_primary || row.ref_table ? { ignoreInRead: true } : {}),
    ...(row.ref_table
      ? { backendChunkReference: toKebabCase(row.ref_table), backendChunkReferenceField: row.ref_column ?? "id" }
      : {}),
  }))
}
