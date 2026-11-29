import { getPool } from "@/lib/db/pool"
import { GroupRoleError, listGroupRoles } from "@/lib/rbac/group-roles"
import { listTables } from "@/lib/rbac/tables"

// The AppUserRole table (auth-schema template): which group role an app user
// acts as, and which row of each table is theirs.
//
//   { userId: "USR-00002", roleName: "teacher", tableObjectId: { "Students": "STU00001" } }
//
// When that user's query on "Students" runs as "teacher", app.user_id is set
// to "STU00001" - so a row rule "id is the current user" on Students lets
// them see that one student. See as-group-role.ts's runAsAppUser.

export interface AppUserRole {
  id: string
  userId: string
  roleName: string
  tableObjectId: Record<string, string> // { [tableName]: rowKey }
  createdAt: string | null
  updatedAt: string | null
}

export interface AppUserRoleInput {
  userId?: unknown
  roleName?: unknown
  tableObjectId?: unknown
}

export interface AppUserOption {
  id: string
  email: string | null
  name: string | null
}

// Every app user, for picking one in the App User Roles page.
export async function listAppUsers(): Promise<AppUserOption[]> {
  const result = await getPool().query<AppUserOption>(
    `SELECT "id", "email", NULLIF(trim(concat_ws(' ', "firstName", "lastName")), '') AS "name"
       FROM "User" ORDER BY "id"`
  )
  return result.rows
}

// Every mapping, newest first; only one user's when userId is given.
export async function listAppUserRoles(userId?: string): Promise<AppUserRole[]> {
  const result = await getPool().query<AppUserRole>(
    `SELECT "id", "userId", "roleName", COALESCE("tableObjectId", '{}'::jsonb) AS "tableObjectId", "createdAt", "updatedAt"
       FROM "AppUserRole"
      WHERE $1::text IS NULL OR "userId" = $1
      ORDER BY "createdAt" DESC NULLS LAST, "id" DESC`,
    [userId ?? null]
  )
  return result.rows
}

export async function createAppUserRole(input: AppUserRoleInput): Promise<AppUserRole> {
  const { userId, roleName, tableObjectId } = await validate(input)

  const existing = await getPool().query(`SELECT 1 FROM "AppUserRole" WHERE "userId" = $1 AND "roleName" = $2`, [
    userId,
    roleName,
  ])
  if (existing.rowCount) {
    throw new GroupRoleError(`User "${userId}" already has the role "${roleName}" - update that mapping instead.`, 409)
  }

  const result = await getPool().query<AppUserRole>(
    `INSERT INTO "AppUserRole" ("userId", "roleName", "tableObjectId", "createdAt", "updatedAt")
     VALUES ($1, $2, $3::jsonb, now(), now())
     RETURNING "id", "userId", "roleName", "tableObjectId", "createdAt", "updatedAt"`,
    [userId, roleName, JSON.stringify(tableObjectId)]
  )
  return result.rows[0]
}

// Replaces the table -> key map of one mapping (user and role stay).
export async function updateAppUserRoleTables(id: string, tableObjectId: unknown): Promise<AppUserRole> {
  const tables = await validateTableObjectId(tableObjectId)
  const result = await getPool().query<AppUserRole>(
    `UPDATE "AppUserRole" SET "tableObjectId" = $2::jsonb, "updatedAt" = now()
      WHERE "id" = $1
      RETURNING "id", "userId", "roleName", "tableObjectId", "createdAt", "updatedAt"`,
    [id, JSON.stringify(tables)]
  )
  if (!result.rows[0]) {
    throw new GroupRoleError(`No app user role with id "${id}".`, 404)
  }
  return result.rows[0]
}

export async function deleteAppUserRole(id: string): Promise<void> {
  const result = await getPool().query(`DELETE FROM "AppUserRole" WHERE "id" = $1`, [id])
  if (!result.rowCount) {
    throw new GroupRoleError(`No app user role with id "${id}".`, 404)
  }
}

async function validate(input: AppUserRoleInput) {
  if (typeof input.userId !== "string" || input.userId.trim() === "") {
    throw new GroupRoleError('"userId" is required.', 400)
  }
  if (typeof input.roleName !== "string" || input.roleName.trim() === "") {
    throw new GroupRoleError('"roleName" is required.', 400)
  }
  const userId = input.userId.trim()
  const roleName = input.roleName.trim()

  // Only group roles created on the Group Roles page - never a Postgres/Neon role.
  if (!(await listGroupRoles()).some((role) => role.name === roleName)) {
    throw new GroupRoleError(`No group role named "${roleName}" - create it under Team → Group Roles first.`, 400)
  }
  const user = await getPool().query(`SELECT 1 FROM "User" WHERE "id" = $1`, [userId])
  if (!user.rowCount) {
    throw new GroupRoleError(`No user with id "${userId}".`, 400)
  }
  return { userId, roleName, tableObjectId: await validateTableObjectId(input.tableObjectId ?? {}) }
}

// { [tableName]: rowKey } - every table must be real, every key a non-empty
// string (it's what app.user_id is set to, and settings are text).
async function validateTableObjectId(value: unknown): Promise<Record<string, string>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new GroupRoleError('"tableObjectId" must be an object like { "Students": "STU00001" }.', 400)
  }
  const tableNames = new Set((await listTables()).map((table) => table.name))
  const cleaned: Record<string, string> = {}
  for (const [table, key] of Object.entries(value)) {
    if (!tableNames.has(table)) {
      throw new GroupRoleError(`"tableObjectId" names "${table}", which isn't a table.`, 400)
    }
    if (typeof key !== "string" || key.trim() === "") {
      throw new GroupRoleError(`"tableObjectId.${table}" must be a non-empty text key.`, 400)
    }
    cleaned[table] = key.trim()
  }
  return cleaned
}
