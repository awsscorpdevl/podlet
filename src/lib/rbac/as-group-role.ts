import { escapeIdentifier, type PoolClient } from "pg"
import { getPool } from "@/lib/db/pool"

// Runs a member's request inside their Postgres group role, so the role's
// table/column permissions AND row policies all apply:
//
//   BEGIN;
//   SET LOCAL ROLE teacher;                                -- the group
//   SELECT set_config('app.user_id', 'USR-00002', true);   -- the signed-in user
//   ...the request's SQL...
//   COMMIT;
//
// Both settings end with the transaction, so the pooled connection goes
// back clean. Roles, their permissions and row policies are created in
// orchestration's Access page (its RBAC module); which role a user acts as
// comes from their scopes in rbac.role_scope (podlet's Team -> Scopes page).

// The setting policies read: always the signed-in user's own id, which is
// what orchestration's "is current user" and "in scope of" policies (and
// rbac.role_scope) compare against.
export const APP_USER_SETTING = "app.user_id"

// Podlet's own login, made on orchestration's Client database page: read /
// add / edit / delete rows, no structure changes; the top role.
export const PODLET_ADMIN_ROLE = "podlet_admin"

/** A refusal with its HTTP status (no group role, unknown group, ...). */
export class RbacRuntimeError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message)
  }
}

/**
 * The group role a user acts as on this table - taken from their scopes
 * (rbac.role_scope, managed on podlet's Scopes page): a user acts as a role
 * they have scope rows in. With scopes in more than one role, the first of:
 *   0. the role they picked to work as (session.activeRole), if they still have it
 *   1. a role with a scope on this very table (it's the root)
 *   2. their only role
 *   3. a role that has any permission on this table (GRANT, from orchestration)
 *   4. the first by name
 * null when the user has no scope rows at all, or RBAC isn't enabled (no
 * rbac.role_scope yet) - the request is then refused.
 */
export async function resolveUserRole(
  appUserId: string,
  table: string,
  activeRole: string | null = null
): Promise<{ roleName: string } | null> {
  const pool = getPool()
  const scopeTable = await pool.query<{ exists: boolean }>(`SELECT to_regclass('rbac.role_scope') IS NOT NULL AS exists`)
  if (!scopeTable.rows[0]?.exists) {
    return null
  }
  const result = await pool.query<{ roleName: string; scopesThisTable: boolean; canUseTable: boolean }>(
    `SELECT s.role_name AS "roleName",
            bool_or(s.root_table = $2) AS "scopesThisTable",
            COALESCE(bool_or(
              r.oid IS NOT NULL AND to_regclass(format('public.%I', $2::text)) IS NOT NULL AND (
                has_table_privilege(r.oid, to_regclass(format('public.%I', $2::text)), 'SELECT,INSERT,UPDATE,DELETE')
                OR has_any_column_privilege(r.oid, to_regclass(format('public.%I', $2::text)), 'SELECT,INSERT,UPDATE'))
            ), false) AS "canUseTable"
       FROM rbac.role_scope s
       LEFT JOIN pg_roles r ON r.rolname = s.role_name
      WHERE s.user_id = $1
      GROUP BY s.role_name
      ORDER BY s.role_name`,
    [appUserId, table]
  )
  const roles = result.rows
  const chosen =
    (activeRole ? roles.find((role) => role.roleName === activeRole) : undefined) ??
    roles.find((role) => role.scopesThisTable) ??
    (roles.length === 1 ? roles[0] : undefined) ??
    roles.find((role) => role.canUseTable) ??
    roles[0]
  return chosen ? { roleName: chosen.roleName } : null
}

/**
 * What the role may do on one table, as Postgres itself answers it (its own
 * grants, plus anything inherited): INSERT/DELETE for the whole row,
 * SELECT/UPDATE per column. Row policies aren't part of it - those only
 * apply by running the query as the role.
 */
export async function readRolePrivileges(
  roleName: string,
  table: string,
  columns: string[]
): Promise<{ canCreate: boolean; canDelete: boolean; columns: Record<string, { canRead: boolean; canUpdate: boolean }> }> {
  const tableRef = `public.${escapeIdentifier(table)}`
  const result = await getPool().query<{
    column: string
    canRead: boolean
    canUpdate: boolean
    canCreate: boolean
    canDelete: boolean
  }>(
    `SELECT c AS column,
            has_column_privilege($1, $2, c, 'SELECT') AS "canRead",
            has_column_privilege($1, $2, c, 'UPDATE') AS "canUpdate",
            has_table_privilege($1, $2, 'INSERT') AS "canCreate",
            has_table_privilege($1, $2, 'DELETE') AS "canDelete"
       FROM unnest($3::text[]) AS c`,
    [roleName, tableRef, columns]
  )
  return {
    canCreate: result.rows[0]?.canCreate ?? false,
    canDelete: result.rows[0]?.canDelete ?? false,
    columns: Object.fromEntries(result.rows.map((row) => [row.column, { canRead: row.canRead, canUpdate: row.canUpdate }])),
  }
}

/**
 * Runs fn as the user's group role for this table, with app.user_id set to
 * the user's own id. A user with no scope in any role is refused (403).
 */
export async function runAsAppUser<T>(
  appUserId: string,
  table: string,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const resolved = await resolveUserRole(appUserId, table)
  if (!resolved) {
    console.log(`[as-group-role] user ${appUserId} on "${table}": no group role - refused`)
    throw new RbacRuntimeError(
      `User "${appUserId}" has no role - the owner can give them a scope in a role on Team → Scopes.`,
      403
    )
  }
  console.log(`[as-group-role] user ${appUserId} on "${table}": role "${resolved.roleName}"`)
  return runAsGroupRole(resolved.roleName, appUserId, fn)
}

export async function runAsGroupRole<T>(
  role: string,
  userId: string | null,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  // Never a Postgres/Neon/superuser role - only a custom, no-login group,
  // or podlet's own login (podlet_admin) when podlet is connected as it:
  // then there's nothing to switch into, only the user to set.
  const asSelf = role === PODLET_ADMIN_ROLE && (await connectedAs()) === role
  if (!asSelf && !(await isGroupRole(role))) {
    throw new RbacRuntimeError(`"${role}" is not a group role.`, 403)
  }
  const client = await getPool().connect()
  // Server-console trace, so the statements that ran can be read (and
  // pasted into a SQL editor); fn's own SQL is logged by whatever runs it.
  const log = (line: string) => console.log(`[as-group-role] ${line}`)
  try {
    if (!asSelf) await ensureCanSwitchTo(client, role)
    log("BEGIN;")
    await client.query("BEGIN")
    if (!asSelf) {
      const setRole = `SET LOCAL ROLE ${escapeIdentifier(role)};`
      log(setRole)
      await client.query(setRole)
    }
    if (userId !== null) {
      // true = for this transaction only.
      log(`SELECT set_config('${APP_USER_SETTING}', '${userId.replace(/'/g, "''")}', true);`)
      await client.query("SELECT set_config($1, $2, true)", [APP_USER_SETTING, userId])
    }
    const result = await fn(client)
    log("COMMIT;")
    await client.query("COMMIT")
    return result
  } catch (error) {
    log(`ROLLBACK; -- ${error instanceof Error ? error.message : String(error)}`)
    await client.query("ROLLBACK").catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

// The login podlet's pool connects as (cached - it never changes while
// the app runs).
let connectedAsCache: Promise<string> | null = null
function connectedAs(): Promise<string> {
  connectedAsCache ??= getPool()
    .query<{ user: string }>("SELECT current_user AS user")
    .then((result) => result.rows[0].user)
    .catch((error) => {
      connectedAsCache = null
      throw error
    })
  return connectedAsCache
}

// Same rule as orchestration's groups list: a custom NOLOGIN role that's not
// a superuser, not Postgres's own (pg_*) and not Neon's.
async function isGroupRole(role: string): Promise<boolean> {
  const result = await getPool().query(
    `SELECT 1 FROM pg_roles
      WHERE rolname = $1 AND NOT rolcanlogin AND NOT rolsuper AND oid >= 16384
        AND rolname NOT LIKE 'pg\\_%' AND rolname NOT LIKE 'neon%'`,
    [role]
  )
  return (result.rowCount ?? 0) > 0
}

// The app's DB user needs "SET TRUE" membership to SET ROLE into a group
// (Postgres 16+). Orchestration grants it when it creates a group; a group
// made by hand may not have it, so this adds it once. INHERIT FALSE: the app
// user doesn't gain the group's permissions itself.
async function ensureCanSwitchTo(client: PoolClient, role: string): Promise<void> {
  const result = await client.query<{ can: boolean | null }>(
    `SELECT bool_or(m.set_option) AS can
       FROM pg_auth_members m
      WHERE m.roleid = (SELECT oid FROM pg_roles WHERE rolname = $1)
        AND m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)`,
    [role]
  )
  if (!result.rows[0]?.can) {
    await client.query(`GRANT ${escapeIdentifier(role)} TO CURRENT_USER WITH SET TRUE, INHERIT FALSE`)
  }
}
