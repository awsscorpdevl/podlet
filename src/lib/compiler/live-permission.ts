import type { Pool } from "pg"
import type { FieldDefinition, FieldPermission, PermissionRecord } from "./permission-guard"
import { compileRawSql } from "./raw-sql-compiler"

// Replaces permission-db.ts's old static, hardcoded, single-demo-user
// in-memory table - the real source of truth is now a user's own
// RoleAssignment -> TableAccess -> FieldAccess rows (the whole access-
// management admin UI built this session). The SQL itself is NOT
// hand-written here, though - it lives on role-assignment's own
// "permission-record" query (see orchestration-backend's
// buildRoleAssignmentPermissionQuery), same as every other query in this
// app, compiled through the exact same raw-sql-compiler.ts every normal
// request already goes through. This file's only job is: run that
// query with {userId, tableName}, then reshape its two row-sets into the
// PermissionRecord shape permission-guard.ts's own applyInputTypeGuard/
// getPermissionSummary already expect - neither of them changed how a
// record is READ, only where route.ts gets one from.
//
// A user can hold more than one RoleAssignment (more than one role) -
// when two roles both grant TableAccess on the same table, the query
// itself merges them with a plain OR per capability (Postgres's own
// bool_or): if ANY of a user's roles grants canRead on a field, they can
// read it, the usual "permissive union" semantics an RBAC system wants
// rather than picking just one role arbitrarily.
export interface PermissionRecordQuery {
  rawPipeline?: string[]
  inputType?: Record<string, FieldDefinition>
}

export async function fetchPermissionRecord(
  pool: Pool,
  userId: string,
  chunkId: string,
  tableName: string,
  alias: string,
  query: PermissionRecordQuery | undefined
): Promise<PermissionRecord | undefined> {
  if (!query?.rawPipeline) {
    throw new Error(`live-permission: role-assignment chunk has no "permission-record" query`)
  }

  // Not routed through applyInputTypeGuard (that would be circular - this
  // IS the data applyInputTypeGuard itself needs, computed before any
  // permission exists to check) - systemContext is built directly from
  // the two trusted, server-resolved values this function was already
  // given, same way route.ts's own POST handler builds one normally via
  // the guard for every other query.
  const systemContext = { userId, tableName }

  const [chunkRows, fieldRows] = await Promise.all(
    query.rawPipeline.map(async (sqlTemplate) => {
      const { sql, params } = compileRawSql(sqlTemplate, query.inputType, systemContext)
      const result = await pool.query(sql, params)
      return result.rows
    })
  )

  const chunkRow = chunkRows[0] as { canCreate: boolean | null; canDelete: boolean | null; tableAccessCount: string } | undefined
  // Zero matching TableAccess rows means no role this user holds grants
  // ANY access to this table at all - same "no record" the old static
  // permissionDb left callers to handle (fail-closed for a non-owner,
  // bypassed outright for an owner). "tableAccessCount" (not a null
  // check on the bool_or columns) is the actual signal here, since
  // bool_or already returns one row with null aggregates - not zero
  // rows - when nothing matched.
  if (!chunkRow || Number(chunkRow.tableAccessCount) === 0) {
    return undefined
  }

  const fields: FieldPermission[] = (fieldRows as { fieldName: string; canRead: boolean; canWrite: boolean }[]).map((row) => ({
    field: `${alias}.${row.fieldName}`,
    canRead: row.canRead,
    canUpdate: row.canWrite,
  }))

  return {
    chunkId,
    userId,
    canCreate: chunkRow.canCreate ?? false,
    canDelete: chunkRow.canDelete ?? false,
    fields,
  }
}
