import { escapeIdentifier } from "pg"
import { getPool } from "@/lib/db/pool"
import { RbacRuntimeError } from "@/lib/rbac/as-group-role"
import { requireRole } from "@/lib/rbac/roles"

// Role scopes: which rows of a ROOT table a user gets while acting as a
// role, stored in rbac.role_scope - e.g. teacher + USR-00002 -> AcademicClasses
// -> ADC00001. "In scope of" policies (made in orchestration) follow the
// foreign keys to the root and check these rows, using app.user_id (the
// user's id) and the role the request runs as. Changing someone's access is
// just adding or removing rows here - no policy changes.
//
// The rbac schema belongs to orchestration: it's created when RBAC is
// enabled there. podlet never creates it - without it these refuse with 409.

export interface Scope {
  role: string
  userId: string
  username: string | null
  email: string | null
  rootTable: string
  ids: string[]
}

export interface ScopeInput {
  role?: unknown
  userId?: unknown
  rootTable?: unknown
  ids?: unknown
}

async function requireScopeTable() {
  const result = await getPool().query(`SELECT to_regclass('rbac.role_scope') IS NOT NULL AS exists`)
  if (!result.rows[0]?.exists) {
    throw new RbacRuntimeError("RBAC isn't enabled for this database - enable it in orchestration's Access page first.", 409)
  }
}

/** A real public table with an "id" column (scope rows store root ids). */
async function requireRootTable(table: string) {
  const result = await getPool().query(
    `SELECT 1 FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
        AND c.relname = $1 AND a.attname = 'id' AND a.attnum > 0 AND NOT a.attisdropped`,
    [table]
  )
  if (!result.rowCount) {
    throw new RbacRuntimeError(`"${table}" isn't a table with an "id" column, so it can't be a scope root.`, 404)
  }
}

/**
 * The tables the orchestration admin has made scope roots: the ones an
 * "in scope of" row policy points at. Read from the policies themselves -
 * their condition (or the rbac.chain_* function a longer chain uses)
 * checks "root_table = '<root>'". A table no policy uses as a root isn't
 * offered: scopes on it would change nothing.
 */
export async function listScopeRootTables(): Promise<string[]> {
  const result = await getPool().query<{ name: string }>(
    `SELECT DISTINCT found.m[1] AS name
       FROM (
         SELECT regexp_matches(coalesce(qual, '') || ' ' || coalesce(with_check, ''), 'root_table = ''([^'']+)''', 'g') AS m
           FROM pg_policies WHERE schemaname = 'public'
         UNION ALL
         SELECT regexp_matches(p.prosrc, 'root_table = ''([^'']+)''', 'g')
           FROM pg_proc p
          WHERE p.pronamespace = to_regnamespace('rbac') AND p.proname LIKE 'chain\\_%'
       ) found
      WHERE to_regclass(format('public.%I', found.m[1])) IS NOT NULL
      ORDER BY 1`
  )
  return result.rows.map((row) => row.name)
}

async function requireScopeRoot(table: string) {
  if (!(await listScopeRootTables()).includes(table)) {
    throw new RbacRuntimeError(
      `"${table}" isn't a scope root yet - the orchestration admin makes one with an "in scope of" row policy on the Access page.`,
      409
    )
  }
}

const MAX_ROWS_PAGE = 50

/**
 * One page of a root table's rows for the scope form's row-picker dialog:
 * every column of each row, plus "label" (a name-like column, e.g.
 * className, shown on the picked chips). Search matches any column's text,
 * case-insensitive. Reads only.
 */
export async function getRootRows(
  rootTable: string,
  options: { search?: string; page?: number; limit?: number } = {}
) {
  await requireRootTable(rootTable)
  await requireScopeRoot(rootTable)
  const pool = getPool()
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 20) || 20, 1), MAX_ROWS_PAGE)
  const page = Math.max(Math.trunc(options.page ?? 1) || 1, 1)
  const search = options.search?.trim() ?? ""

  // The label column: a text column whose name says name/title/label (e.g.
  // className, studentName) if there is one, else the first text column
  // after id (by table order).
  const label = (
    await pool.query<{ name: string }>(
      `SELECT a.attname::text AS name FROM pg_attribute a
        WHERE a.attrelid = to_regclass(format('public.%I', $1::text)) AND a.attnum > 0 AND NOT a.attisdropped
          AND a.attname <> 'id' AND format_type(a.atttypid, a.atttypmod) IN ('text', 'character varying')
        ORDER BY (a.attname ~* '(name|title|label)') DESC, a.attnum
        LIMIT 1`,
      [rootTable]
    )
  ).rows[0]?.name
  const columns = (
    await pool.query<{ name: string }>(
      `SELECT a.attname::text AS name FROM pg_attribute a
        WHERE a.attrelid = to_regclass(format('public.%I', $1::text)) AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY a.attnum`,
      [rootTable]
    )
  ).rows.map((row) => row.name)

  const table = `public.${escapeIdentifier(rootTable)}`
  // "t::text" is the whole row as text, so one ILIKE searches every column.
  const where = `($1 = '' OR t::text ILIKE '%' || $1 || '%')`

  const [rows, count] = await Promise.all([
    pool.query<Record<string, unknown>>(
      `SELECT t.* FROM ${table} t WHERE ${where} ORDER BY t.id LIMIT $2 OFFSET $3`,
      [search, limit, (page - 1) * limit]
    ),
    pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM ${table} t WHERE ${where}`, [search]),
  ])
  return {
    columns,
    rows: rows.rows.map((row) => ({
      id: String(row.id),
      label: label && row[label] != null ? String(row[label]) : null,
      values: row,
    })),
    total: count.rows[0]?.total ?? 0,
    page,
    limit,
    labelColumn: label ?? null,
  }
}

/**
 * Choices for the scope form: the users and the scope roots the
 * orchestration admin has set up (listScopeRootTables). Rows come page by
 * page from getRootRows. Reads only; works whether or not RBAC is enabled
 * (rbacEnabled says which).
 */
export async function getScopeOptions() {
  const pool = getPool()
  const [users, rootTables, enabled] = await Promise.all([
    pool.query<{ id: string; username: string | null; email: string | null }>(
      `SELECT id, username, email FROM public."User" ORDER BY id`
    ),
    listScopeRootTables(),
    pool.query<{ exists: boolean }>(`SELECT to_regclass('rbac.role_scope') IS NOT NULL AS exists`),
  ])
  return {
    rbacEnabled: Boolean(enabled.rows[0]?.exists),
    users: users.rows,
    rootTables,
  }
}

/** Every scope, grouped per role + user + root table; optionally one root table / one user. */
export async function listScopes(filter: { rootTable?: string; userId?: string } = {}): Promise<Scope[]> {
  await requireScopeTable()
  const result = await getPool().query<Scope>(
    `SELECT s.role_name AS role, s.user_id AS "userId", u.username, u.email, s.root_table AS "rootTable",
            array_agg(s.root_id ORDER BY s.root_id) AS ids
       FROM rbac.role_scope s
       JOIN public."User" u ON u.id = s.user_id
      WHERE ($1::text IS NULL OR s.root_table = $1)
        AND ($2::text IS NULL OR s.user_id = $2)
      GROUP BY s.role_name, s.user_id, u.username, u.email, s.root_table
      ORDER BY s.root_table, s.role_name, s.user_id`,
    [filter.rootTable ?? null, filter.userId ?? null]
  )
  return result.rows
}

async function readInput(input: ScopeInput) {
  const text = (value: unknown, field: string) => {
    if (typeof value !== "string" || value.trim() === "") {
      throw new RbacRuntimeError(`"${field}" is required.`, 400)
    }
    return value.trim()
  }
  const role = text(input.role, "role")
  const userId = text(input.userId, "userId")
  const rootTable = text(input.rootTable, "rootTable")
  if (!Array.isArray(input.ids) || input.ids.length === 0 || !input.ids.every((id) => typeof id === "string" && id.trim() !== "")) {
    throw new RbacRuntimeError(`"ids" must be a list of ${rootTable} ids, e.g. ["ADC00001"].`, 400)
  }
  const ids = [...new Set((input.ids as string[]).map((id) => id.trim()))]

  await requireScopeTable()
  await requireRole(role)
  const user = await getPool().query(`SELECT 1 FROM public."User" WHERE id = $1`, [userId])
  if (!user.rowCount) {
    throw new RbacRuntimeError(`No user with id "${userId}".`, 404)
  }
  await requireRootTable(rootTable)
  return { role, userId, rootTable, ids }
}

/** Adds root rows to a user's scope in a role. Every id must be a real row. Already there = skipped. */
export async function addScope(input: ScopeInput) {
  const { role, userId, rootTable, ids } = await readInput(input)
  // Removing stays allowed on any root, to clean up after a policy is gone.
  await requireScopeRoot(rootTable)
  const found = await getPool().query<{ id: string }>(
    `SELECT id::text AS id FROM public.${escapeIdentifier(rootTable)} WHERE id::text = ANY ($1::text[])`,
    [ids]
  )
  const missing = ids.filter((id) => !found.rows.some((row) => row.id === id))
  if (missing.length > 0) {
    throw new RbacRuntimeError(`${rootTable} has no row with id ${missing.map((id) => `"${id}"`).join(", ")}.`, 404)
  }
  const inserted = await getPool().query(
    `INSERT INTO rbac.role_scope (role_name, user_id, root_table, root_id)
     SELECT $1, $2, $3, unnest($4::text[]) ON CONFLICT DO NOTHING`,
    [role, userId, rootTable, ids]
  )
  return { role, userId, rootTable, ids, added: inserted.rowCount ?? 0 }
}

/** Removes root rows from a user's scope in a role. */
export async function removeScope(input: ScopeInput) {
  const { role, userId, rootTable, ids } = await readInput(input)
  const deleted = await getPool().query(
    `DELETE FROM rbac.role_scope
      WHERE role_name = $1 AND user_id = $2 AND root_table = $3 AND root_id = ANY ($4::text[])`,
    [role, userId, rootTable, ids]
  )
  return { role, userId, rootTable, ids, removed: deleted.rowCount ?? 0 }
}
