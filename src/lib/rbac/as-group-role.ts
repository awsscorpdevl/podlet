import { escapeIdentifier, escapeLiteral, type PoolClient } from "pg"
import { getPool } from "@/lib/db/pool"
import { GroupRoleError, listGroupRoles } from "@/lib/rbac/group-roles"
import { APP_USER_SETTING } from "@/lib/rbac/row-policies"
import { listAppUserRoles } from "@/lib/rbac/app-user-roles"

// Runs queries the way a signed-in user's requests should, so the group
// role's column permissions AND row rules all apply:
//   BEGIN;
//   SET LOCAL ROLE teacher;
//   SELECT set_config('app.user_id', '<userId>', true);
//   ...fn's queries...
//   COMMIT;
// Both settings end with the transaction, so the pooled connection goes
// back clean. Example:
//   const rows = await runAsGroupRole("teacher", session.userId, (client) =>
//     client.query('SELECT * FROM "Students"').then((r) => r.rows))
export async function runAsGroupRole<T>(
  role: string,
  userId: string | null,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  // Only roles created here - never a Postgres/Neon role.
  if (!(await listGroupRoles()).some((r) => r.name === role)) {
    throw new GroupRoleError(`No group role named "${role}" was created here.`, 404)
  }
  const client = await getPool().connect()
  // Server-console trace of the wrapper, so the statements actually run can
  // be read (and pasted into a SQL editor) - fn's own queries are logged by
  // whatever runs them (route.ts's runRawPipeline logs "runChunk SQL").
  const log = (line: string) => console.log(`[as-group-role] ${line}`)
  try {
    await ensureCanSwitchTo(client, role)
    log("BEGIN;")
    await client.query("BEGIN")
    const setRole = `SET LOCAL ROLE ${escapeIdentifier(role)};`
    log(setRole)
    await client.query(setRole)
    if (userId !== null) {
      // true = for this transaction only.
      log(`SELECT set_config('${APP_USER_SETTING}', ${escapeLiteral(userId)}, true);`)
      await client.query("SELECT set_config($1, $2, true)", [APP_USER_SETTING, userId])
    } else {
      log(`-- ${APP_USER_SETTING} not set (no key for this table): "is the current user" rules match no rows`)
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

// The same, but worked out from the AppUserRole table: the app user's group
// role, and as app.user_id the key mapped for THIS table in their
// tableObjectId ({ "Students": "STU00001" } -> 'STU00001' for Students). A
// table with no mapped key runs with app.user_id unset, so "is the current
// user" rules match nothing there. Example:
//   const rows = await runAsAppUser(session.userId, "Students", (client) =>
//     client.query('SELECT * FROM "Students"').then((r) => r.rows))
// A user with no AppUserRole row is refused. A user with several roles uses
// the one whose tableObjectId maps this table, else the oldest.
export async function runAsAppUser<T>(
  appUserId: string,
  table: string,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const resolved = await resolveAppUserRole(appUserId, table)
  if (!resolved) {
    console.log(`[as-group-role] user ${appUserId} on "${table}": no group role - refused`)
    throw new GroupRoleError(`User "${appUserId}" has no group role - add one under Team → App User Roles.`, 403)
  }
  console.log(
    `[as-group-role] user ${appUserId} on "${table}": role "${resolved.roleName}", app.user_id ${resolved.appUserId ?? "(none)"}`
  )
  return runAsGroupRole(resolved.roleName, resolved.appUserId, fn)
}

// Which group role a user acts as on one table, and the app.user_id for it
// (null when their mapping has no key for this table) - the one rule both
// runAsAppUser and the dynamic API's permission check use, so they always
// pick the same role. null when the user has no AppUserRole at all.
export async function resolveAppUserRole(
  appUserId: string,
  table: string
): Promise<{ roleName: string; appUserId: string | null } | null> {
  const mappings = (await listAppUserRoles(appUserId)).reverse() // oldest first
  const mapping = mappings.find((m) => table in m.tableObjectId) ?? mappings[0]
  return mapping ? { roleName: mapping.roleName, appUserId: mapping.tableObjectId[table] ?? null } : null
}

// What the role may do on one table, as Postgres itself answers it (its own
// grants, plus anything inherited from roles it belongs to): INSERT/DELETE
// for the whole row, SELECT/UPDATE per column. Row rules aren't part of it -
// those can only be applied by running the query as the role.
export async function readRolePrivileges(
  roleName: string,
  table: string,
  columns: string[]
): Promise<{ canCreate: boolean; canDelete: boolean; columns: Record<string, { canRead: boolean; canUpdate: boolean }> }> {
  const tableRef = `public.${escapeIdentifier(table)}`
  const result = await getPool().query<{ column: string; canRead: boolean; canUpdate: boolean; canCreate: boolean; canDelete: boolean }>(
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

// New roles are granted to the app's DB user "WITH SET TRUE" when created
// (group-roles.ts); a role made before that isn't, so this adds it once. A
// role can hold several memberships (one per grantor), hence bool_or.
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
