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
}

// What the "demo-user" (see every other requestName in this app) can
// create/delete on this chunk as a whole, and read/update per field -
// mirrors permission-guard.ts's own PermissionSummary shape, kept as a
// separate copy here rather than importing it since that file is
// server-only (@/app/api/data/permission-db).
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

export interface ChunkMetadata {
  table: string
  alias: string
  columns: ChunkColumnMetadata[]
  permissions?: ChunkPermissions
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
  return { ...body.metadata, permissions: body.permissions }
}
