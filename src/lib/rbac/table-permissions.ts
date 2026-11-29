import { escapeIdentifier, type PoolClient } from "pg"
import { getPool } from "@/lib/db/pool"
import { GroupRoleError, listGroupRoles } from "@/lib/rbac/group-roles"
import { listTables } from "@/lib/rbac/tables"
import {
  applyRowPolicies,
  readRowPolicies,
  readRowSecurity,
  setRowSecurity,
  type RowPolicy,
  type RowPolicyDraft,
} from "@/lib/rbac/row-policies"

// What one group role may do on one table, as real Postgres privileges:
//   canCreate -> INSERT  (whole row)
//   canDelete -> DELETE  (whole row)
//   canRead   -> SELECT  (per column)
//   canUpdate -> UPDATE  (per column)
// Only privileges granted DIRECTLY to the role are read and changed here -
// nothing inherited from another role, nothing given to everyone (PUBLIC).
//
// On top of those, row-level rules (row-policies.ts) limit WHICH rows a
// role's privileges apply to, once the table's row-level security is on.

export interface ColumnPermission {
  canRead: boolean
  canUpdate: boolean
}

export interface RolePermissions {
  role: string
  canCreate: boolean
  canDelete: boolean
  columns: Record<string, ColumnPermission>
  rowPolicies: RowPolicy[]
}

export interface TablePermissions {
  table: string
  columns: string[]
  // Whether row-level rules are switched on for this table (all roles).
  rlsEnabled: boolean
  roles: RolePermissions[]
}

// A change for one role - anything left out stays as it is.
export interface PermissionChange {
  canCreate?: boolean
  canDelete?: boolean
  columns?: Record<string, Partial<ColumnPermission>>
  // The role's full list of row rules: ones with a "name" are kept, ones
  // without are created, and its rules missing from the list are removed.
  rowPolicies?: RowPolicyDraft[]
  // Switches row-level security for the whole table (every role).
  rlsEnabled?: boolean
}

// Every app group role's permissions on one table (roles with none get all
// false, so the UI can show every role).
export async function getTablePermissions(table: string): Promise<TablePermissions> {
  const columns = await requireTable(table)
  const roles = await listGroupRoles()
  const client = await getPool().connect()
  try {
    const grants = await readGrants(client, table)
    const policies = await readRowPolicies(client, table)
    return {
      table,
      columns,
      rlsEnabled: await readRowSecurity(client, table),
      roles: roles.map((role) => toRolePermissions(role.name, columns, grants, policies)),
    }
  } finally {
    client.release()
  }
}

// Applies a change for one role and returns its new permissions. All the
// GRANT/REVOKE and row-rule statements run in one transaction - all or
// nothing.
export async function updateTablePermissions(
  table: string,
  role: string,
  change: PermissionChange
): Promise<{ permissions: RolePermissions; rlsEnabled: boolean }> {
  const columns = await requireTable(table)
  if (!(await listGroupRoles()).some((r) => r.name === role)) {
    throw new GroupRoleError(`No group role named "${role}" was created here.`, 404)
  }
  const unknown = Object.keys(change.columns ?? {}).filter((column) => !columns.includes(column))
  if (unknown.length > 0) {
    throw new GroupRoleError(`"${table}" has no column ${unknown.map((c) => `"${c}"`).join(", ")}.`, 400)
  }

  const client = await getPool().connect()
  try {
    await client.query("BEGIN")
    const current = toRolePermissions(role, columns, await readGrants(client, table), [])
    const tableSql = `public.${escapeIdentifier(table)}`
    const roleSql = escapeIdentifier(role)

    // Whole-row privileges: a plain grant or revoke when it changes.
    for (const [key, privilege] of [
      ["canCreate", "INSERT"],
      ["canDelete", "DELETE"],
    ] as const) {
      const wanted = change[key]
      if (wanted === undefined || wanted === current[key]) continue
      await client.query(`${wanted ? "GRANT" : "REVOKE"} ${privilege} ON ${tableSql} ${wanted ? "TO" : "FROM"} ${roleSql}`)
    }

    // Creating a row also runs the table's id defaults (nextval of a
    // sequence), which needs USAGE on those sequences - given and taken
    // away together with INSERT.
    if (change.canCreate !== undefined && change.canCreate !== current.canCreate) {
      for (const sequence of await readDefaultSequences(client, table)) {
        await client.query(
          `${change.canCreate ? "GRANT" : "REVOKE"} USAGE ON SEQUENCE ${sequence} ${change.canCreate ? "TO" : "FROM"} ${roleSql}`
        )
      }
    }

    // Per-column privileges: work out the wanted set of columns, then
    // grant the added ones and revoke the removed ones.
    const grants = await readGrants(client, table)
    for (const [key, privilege] of [
      ["canRead", "SELECT"],
      ["canUpdate", "UPDATE"],
    ] as const) {
      const wanted = columns.filter((column) => change.columns?.[column]?.[key] ?? current.columns[column][key])
      const before = columns.filter((column) => current.columns[column][key])
      const tableWide = grants.table.has(`${role}:${privilege}`)

      if (tableWide && wanted.length === columns.length) continue
      if (tableWide) {
        // A grant on the whole table covers every column, so to take one
        // column away it's swapped for per-column grants on the rest.
        await client.query(`REVOKE ${privilege} ON ${tableSql} FROM ${roleSql}`)
        if (wanted.length > 0) await grantColumns(client, privilege, wanted, tableSql, roleSql)
        continue
      }
      const added = wanted.filter((column) => !before.includes(column))
      const removed = before.filter((column) => !wanted.includes(column))
      if (added.length > 0) await grantColumns(client, privilege, added, tableSql, roleSql)
      if (removed.length > 0) {
        await client.query(`REVOKE ${privilege} (${removed.map(escapeIdentifier).join(", ")}) ON ${tableSql} FROM ${roleSql}`)
      }
    }

    if (change.rowPolicies !== undefined) {
      await applyRowPolicies(client, table, columns, role, change.rowPolicies)
    }
    if (change.rlsEnabled !== undefined) {
      await setRowSecurity(client, table, change.rlsEnabled)
    }

    const permissions = toRolePermissions(role, columns, await readGrants(client, table), await readRowPolicies(client, table))
    const rlsEnabled = await readRowSecurity(client, table)
    await client.query("COMMIT")
    return { permissions, rlsEnabled }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

// The table's column names, or a 404 for a name that isn't a real table -
// checked against the catalog, so only real tables ever reach the SQL.
export async function requireTable(table: string): Promise<string[]> {
  const found = (await listTables()).find((t) => t.name === table)
  if (!found) {
    throw new GroupRoleError(`No table named "${table}".`, 404)
  }
  return found.columns.map((column) => column.name)
}

function grantColumns(client: PoolClient, privilege: string, columns: string[], tableSql: string, roleSql: string) {
  return client.query(`GRANT ${privilege} (${columns.map(escapeIdentifier).join(", ")}) ON ${tableSql} TO ${roleSql}`)
}

interface Grants {
  table: Set<string> // "role:PRIVILEGE"
  columns: Set<string> // "role:PRIVILEGE:column"
}

// Direct grants on the table and on each of its columns, read from the
// table's and columns' own access lists.
async function readGrants(client: PoolClient, table: string): Promise<Grants> {
  const tableRows = await client.query<{ grantee: string; privilege: string }>(
    `SELECT r.rolname AS grantee, acl.privilege_type AS privilege
       FROM pg_class c, aclexplode(c.relacl) acl
       JOIN pg_roles r ON r.oid = acl.grantee
      WHERE c.oid = to_regclass(format('public.%I', $1::text))`,
    [table]
  )
  const columnRows = await client.query<{ grantee: string; privilege: string; column: string }>(
    `SELECT r.rolname AS grantee, acl.privilege_type AS privilege, a.attname AS column
       FROM pg_attribute a, aclexplode(a.attacl) acl
       JOIN pg_roles r ON r.oid = acl.grantee
      WHERE a.attrelid = to_regclass(format('public.%I', $1::text)) AND a.attnum > 0 AND NOT a.attisdropped`,
    [table]
  )
  return {
    table: new Set(tableRows.rows.map((row) => `${row.grantee}:${row.privilege}`)),
    columns: new Set(columnRows.rows.map((row) => `${row.grantee}:${row.privilege}:${row.column}`)),
  }
}

// Sequences the table's column defaults call (e.g. "Students"."id"'s
// nextval('"Students_id_seq"')), already quoted for use in SQL.
async function readDefaultSequences(client: PoolClient, table: string): Promise<string[]> {
  const result = await client.query<{ sequence: string }>(
    `SELECT DISTINCT d.refobjid::regclass::text AS sequence
       FROM pg_attrdef ad
       JOIN pg_depend d ON d.classid = 'pg_attrdef'::regclass AND d.objid = ad.oid
       JOIN pg_class s ON s.oid = d.refobjid AND s.relkind = 'S'
      WHERE ad.adrelid = to_regclass(format('public.%I', $1::text))`,
    [table]
  )
  return result.rows.map((row) => row.sequence)
}

function toRolePermissions(role: string, columns: string[], grants: Grants, policies: RowPolicy[]): RolePermissions {
  const has = (privilege: string, column?: string) =>
    grants.table.has(`${role}:${privilege}`) || (column !== undefined && grants.columns.has(`${role}:${privilege}:${column}`))
  return {
    role,
    canCreate: has("INSERT"),
    canDelete: has("DELETE"),
    columns: Object.fromEntries(
      columns.map((column) => [column, { canRead: has("SELECT", column), canUpdate: has("UPDATE", column) }])
    ),
    rowPolicies: policies.filter((policy) => policy.role === role),
  }
}
