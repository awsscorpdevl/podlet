// Shared between create-record-dialog and foreign-key-picker-dialog -
// both need a chunk's own declared "metadata" (its real columns, each
// with dataType/keyType/backendChunkReference[Field]) to know what
// fields exist and which ones are foreign keys.

export interface ChunkColumnMetadata {
  column: string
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
}

// What the "demo-user" (see every other requestName in this app) can
// create/delete on this chunk as a whole, and read/update per field -
// mirrors permission-guard.ts's own PermissionSummary shape, kept as a
// separate copy here rather than importing it since that file is
// server-only (@/lib/compiler/permission-guard).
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
}

// A row's own keys are "alias.column" (see EmbeddedDataTable/MainTable's
// own "columns"), but a column's dataType only exists under its plain
// name in metadata.columns - this builds the one lookup table that maps
// a row key straight to its dataType, for formatCellValue.
export function buildFieldDataTypes(metadata: ChunkMetadata | null | undefined): Record<string, string> {
  if (!metadata) {
    return {}
  }
  return Object.fromEntries(metadata.columns.map((column) => [`${metadata.alias}.${column.column}`, column.dataType]))
}

export async function fetchChunkMetadata(backendId: string): Promise<ChunkMetadata | null> {
  const res = await fetch(`/api/dynamic-api/${encodeURIComponent(backendId)}?userId=demo-user`)
  const body = await res.json()
  if (!res.ok) {
    throw new Error(body?.error ?? "Request failed")
  }
  if (!body.metadata) {
    return null
  }
  return { ...body.metadata, permissions: body.permissions, tableType: body.tableType, bulkCreate: body.bulkCreate }
}
