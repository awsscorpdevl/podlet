import { escapeIdentifier, type PoolClient } from "pg"
import { getPool } from "@/lib/db/pool"
import { GroupRoleError, listGroupRoles } from "@/lib/rbac/group-roles"
import { APP_USER_SETTING } from "@/lib/rbac/row-policies"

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
  try {
    await ensureCanSwitchTo(client, role)
    await client.query("BEGIN")
    await client.query(`SET LOCAL ROLE ${escapeIdentifier(role)}`)
    if (userId !== null) {
      // true = for this transaction only.
      await client.query("SELECT set_config($1, $2, true)", [APP_USER_SETTING, userId])
    }
    const result = await fn(client)
    await client.query("COMMIT")
    return result
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {})
    throw error
  } finally {
    client.release()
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
