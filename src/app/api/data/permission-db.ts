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
    // "students"/"academic-class" are the fundamental (single-table, no
    // join) resources - full read access to every one of their own real
    // fields. chunkId is "students" (not "student") because it's
    // derived from the real table name ("Students") by
    // BackendChunkSyncService, same as every other auto-created chunk
    // below.
    {
      chunkId: "students",
      userId: "f3c73016-ed30-4f6d-926a-a853b73df2da",
      canCreate: true,
      canDelete: true,
      fields: [
        { field: "S.id", canRead: true, canUpdate: false },
        { field: "S.name", canRead: true, canUpdate: true },
        { field: "S.scholarId", canRead: true, canUpdate: true },
        { field: "S.academicClassId", canRead: true, canUpdate: true },
      ],
    },
    {
      chunkId: "academic-class",
      userId: "f3c73016-ed30-4f6d-926a-a853b73df2da",
      canCreate: true,
      canDelete: true,
      fields: [
        { field: "AC.id", canRead: true, canUpdate: false },
        { field: "AC.name", canRead: true, canUpdate: true },
        { field: "AC.session", canRead: true, canUpdate: true },
        { field: "AC.code", canRead: true, canUpdate: true },
      ],
    },
    // Auth-schema fundamental chunks (see
    // orchestration-backend/src/scripts/backfill-template-chunks.ts) -
    // same "full access to every own field, id read-only" convention as
    // student/academic-class above. NOTE: "U.passwordHash" is granted
    // canRead here only to keep that convention uniform - a real
    // permission set for this table should almost certainly exclude it.
    {
      chunkId: "user",
      userId: "f3c73016-ed30-4f6d-926a-a853b73df2da",
      canCreate: true,
      canDelete: true,
      fields: [
        { field: "U.id", canRead: true, canUpdate: false },
        { field: "U.uid", canRead: true, canUpdate: true },
        { field: "U.email", canRead: true, canUpdate: true },
        { field: "U.phone", canRead: true, canUpdate: true },
        { field: "U.username", canRead: true, canUpdate: true },
        { field: "U.userAccountType", canRead: true, canUpdate: true },
        { field: "U.passwordHash", canRead: true, canUpdate: true },
        { field: "U.passwordChangedAt", canRead: true, canUpdate: true },
        { field: "U.isEmailVerified", canRead: true, canUpdate: true },
        { field: "U.isPhoneVerified", canRead: true, canUpdate: true },
        { field: "U.status", canRead: true, canUpdate: true },
        { field: "U.failedLoginAttempts", canRead: true, canUpdate: true },
        { field: "U.lockUntil", canRead: true, canUpdate: true },
        { field: "U.lastLoginAt", canRead: true, canUpdate: true },
        { field: "U.firstName", canRead: true, canUpdate: true },
        { field: "U.lastName", canRead: true, canUpdate: true },
        { field: "U.fileId", canRead: true, canUpdate: true },
        { field: "U.fileObjectKey", canRead: true, canUpdate: true },
        { field: "U.timezone", canRead: true, canUpdate: true },
        { field: "U.createdAt", canRead: true, canUpdate: false },
        { field: "U.updatedAt", canRead: true, canUpdate: false },
      ],
    },
    {
      chunkId: "user-otp",
      userId: "f3c73016-ed30-4f6d-926a-a853b73df2da",
      canCreate: true,
      canDelete: true,
      fields: [
        { field: "UO.id", canRead: true, canUpdate: false },
        { field: "UO.userId", canRead: true, canUpdate: true },
        { field: "UO.purpose", canRead: true, canUpdate: true },
        { field: "UO.otpHash", canRead: true, canUpdate: true },
        { field: "UO.expiresAt", canRead: true, canUpdate: true },
        { field: "UO.sentAt", canRead: true, canUpdate: true },
        { field: "UO.attempts", canRead: true, canUpdate: true },
        { field: "UO.createdAt", canRead: true, canUpdate: false },
        { field: "UO.updatedAt", canRead: true, canUpdate: false },
      ],
    },
    {
      chunkId: "user-reset-token",
      userId: "f3c73016-ed30-4f6d-926a-a853b73df2da",
      canCreate: true,
      canDelete: true,
      fields: [
        { field: "URT.id", canRead: true, canUpdate: false },
        { field: "URT.userId", canRead: true, canUpdate: true },
        { field: "URT.purpose", canRead: true, canUpdate: true },
        { field: "URT.tokenHash", canRead: true, canUpdate: true },
        { field: "URT.expiresAt", canRead: true, canUpdate: true },
        { field: "URT.createdAt", canRead: true, canUpdate: false },
        { field: "URT.updatedAt", canRead: true, canUpdate: false },
      ],
    },
    {
      chunkId: "roles",
      userId: "f3c73016-ed30-4f6d-926a-a853b73df2da",
      canCreate: true,
      canDelete: true,
      fields: [
        { field: "R.id", canRead: true, canUpdate: false },
        { field: "R.name", canRead: true, canUpdate: true },
        { field: "R.createdAt", canRead: true, canUpdate: false },
        { field: "R.updatedAt", canRead: true, canUpdate: false },
      ],
    },
    {
      chunkId: "role-assignment",
      userId: "f3c73016-ed30-4f6d-926a-a853b73df2da",
      canCreate: true,
      canDelete: true,
      fields: [
        { field: "RA.id", canRead: true, canUpdate: false },
        { field: "RA.userId", canRead: true, canUpdate: true },
        { field: "RA.roleId", canRead: true, canUpdate: true },
        { field: "RA.tableAccessId", canRead: true, canUpdate: true },
        { field: "RA.createdAt", canRead: true, canUpdate: false },
        { field: "RA.updatedAt", canRead: true, canUpdate: false },
      ],
    },
    {
      chunkId: "table-access",
      userId: "f3c73016-ed30-4f6d-926a-a853b73df2da",
      canCreate: true,
      canDelete: true,
      fields: [
        { field: "TA.id", canRead: true, canUpdate: false },
        { field: "TA.tableName", canRead: true, canUpdate: true },
        { field: "TA.canCreate", canRead: true, canUpdate: true },
        { field: "TA.canDelete", canRead: true, canUpdate: true },
        { field: "TA.createdAt", canRead: true, canUpdate: false },
        { field: "TA.updatedAt", canRead: true, canUpdate: false },
      ],
    },
    {
      chunkId: "field-access",
      userId: "f3c73016-ed30-4f6d-926a-a853b73df2da",
      canCreate: true,
      canDelete: true,
      fields: [
        { field: "FA.id", canRead: true, canUpdate: false },
        { field: "FA.tableAccessId", canRead: true, canUpdate: true },
        { field: "FA.fieldName", canRead: true, canUpdate: true },
        { field: "FA.canRead", canRead: true, canUpdate: true },
        { field: "FA.canWrite", canRead: true, canUpdate: true },
        { field: "FA.createdAt", canRead: true, canUpdate: false },
        { field: "FA.updatedAt", canRead: true, canUpdate: false },
      ],
    },
    {
      chunkId: "permission-condition",
      userId: "f3c73016-ed30-4f6d-926a-a853b73df2da",
      canCreate: true,
      canDelete: true,
      fields: [
        { field: "PC.id", canRead: true, canUpdate: false },
        { field: "PC.fieldAccessId", canRead: true, canUpdate: true },
        { field: "PC.roleAssignmentId", canRead: true, canUpdate: true },
        { field: "PC.filterField", canRead: true, canUpdate: true },
        { field: "PC.filterValue", canRead: true, canUpdate: true },
        { field: "PC.createdAt", canRead: true, canUpdate: false },
      ],
    },
    // Auto-created by BackendChunkSyncService when the "FeeDetails"
    // table was synced on the canvas (studentId is a real FK to
    // "students" - see its backendChunkReference).
    {
      chunkId: "fee-details",
      userId: "f3c73016-ed30-4f6d-926a-a853b73df2da",
      canCreate: true,
      canDelete: true,
      fields: [
        { field: "FD.id", canRead: true, canUpdate: false },
        { field: "FD.studentId", canRead: true, canUpdate: true },
      ],
    },
  ],
}
