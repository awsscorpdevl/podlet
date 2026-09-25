// In-memory permission records - one row per (chunkId, userId) pair,
// same "stands in for a real table" pattern as fake-db.ts. Resets on
// server restart.

export interface FieldPermission {
  // "alias.column" - matches the exact shape "permittedFields" already
  // expects (e.g. "AC.name", "S.id").
  field: string
  canRead: boolean
  canUpdate: boolean
}

export interface PermissionRecord {
  chunkId: string
  userId: string
  canCreate: boolean
  canDelete: boolean
  fields: FieldPermission[]
}

export const permissionDb: { records: PermissionRecord[] } = {
  records: [
    {
      chunkId: "students",
      userId: "demo-user",
      canCreate: false,
      canDelete: false,
      fields: [
        { field: "AC.id", canRead: true, canUpdate: false },
        { field: "AC.name", canRead: false, canUpdate: false },
        { field: "AC.session", canRead: false, canUpdate: false },
        { field: "AC.code", canRead: false, canUpdate: false },
        { field: "S.id", canRead: true, canUpdate: false },
        { field: "S.name", canRead: true, canUpdate: true },
        { field: "S.scholarId", canRead: true, canUpdate: false },
        { field: "S.academicClassId", canRead: false, canUpdate: false },
      ],
    },
  ],
}
