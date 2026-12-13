import { escapeIdentifier } from "pg"
import { getPool } from "@/lib/db/pool"

// The roles one member works in (from their scopes in rbac.role_scope), for
// the role switcher: a member with more than one picks which they work as
// right now (session.activeRole), so they only ever see one role's pages
// and rows at a time.

export interface MyRole {
  name: string
  // e.g. "Subject teacher" (from "subject_teacher").
  label: string
  // What it covers, readable: e.g. ["Maths · 5A (2026-2027)", ...].
  scopes: string[]
}

/** Just the names - cheap, for the check on every page. */
export async function myRoleNames(userId: string): Promise<string[]> {
  const pool = getPool()
  const exists = await pool.query<{ exists: boolean }>(`SELECT to_regclass('rbac.role_scope') IS NOT NULL AS exists`)
  if (!exists.rows[0]?.exists) return []
  const result = await pool.query<{ name: string }>(
    `SELECT DISTINCT role_name AS name FROM rbac.role_scope WHERE user_id = $1 ORDER BY 1`,
    [userId]
  )
  return result.rows.map((row) => row.name)
}

/** The roles, each with readable names for the rows it covers. */
export async function listMyRoles(userId: string): Promise<MyRole[]> {
  const names = await myRoleNames(userId)
  if (names.length === 0) return []
  const scopes = await getPool().query<{ role: string; table: string; ids: string[] }>(
    `SELECT role_name AS role, root_table AS table, array_agg(root_id ORDER BY root_id) AS ids
       FROM rbac.role_scope WHERE user_id = $1 GROUP BY 1, 2 ORDER BY 1, 2`,
    [userId]
  )
  const roles = new Map<string, MyRole>(names.map((name) => [name, { name, label: roleLabel(name), scopes: [] }]))
  for (const scope of scopes.rows) {
    const labels = await rowLabels(scope.table, scope.ids).catch(() => scope.ids)
    roles.get(scope.role)?.scopes.push(...labels)
  }
  return [...roles.values()]
}

/** "subject_teacher" -> "Subject teacher", "classteacher" -> "Class teacher". */
export function roleLabel(name: string): string {
  const words = name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^(class|subject)(teacher)$/i, "$1 $2")
    .trim()
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const NAME = /name$|^name/i
const CODE = /code$/i

// A row's own name (e.g. a course's "5A (2026-2027)"); a row with no name
// of its own (e.g. a course subject) is named by the rows its foreign keys
// point at ("Maths · 5A (2026-2027)").
export async function rowLabels(table: string, ids: string[]): Promise<string[]> {
  const pool = getPool()
  const rows = (
    await pool.query<{ row: Record<string, unknown> }>(
      `SELECT row_to_json(t) AS row FROM public.${escapeIdentifier(table)} t WHERE t.id::text = ANY ($1::text[])`,
      [ids]
    )
  ).rows.map((r) => r.row)
  const own = (row: Record<string, unknown>) => ownLabel(row, table)
  if (rows.every((row) => own(row))) return rows.map((row) => own(row)!)

  // Foreign keys of this table, names first (subjects before courses).
  const keys = (
    await pool.query<{ column: string; target: string; targetColumn: string }>(
      `SELECT a.attname::text AS column, dst.relname::text AS target, b.attname::text AS "targetColumn"
         FROM pg_constraint c
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
         JOIN pg_class dst ON dst.oid = c.confrelid
         JOIN pg_attribute b ON b.attrelid = c.confrelid AND b.attnum = c.confkey[1]
        WHERE c.contype = 'f' AND cardinality(c.conkey) = 1 AND c.conrelid = to_regclass(format('public.%I', $1::text))
        ORDER BY a.attnum DESC`,
      [table]
    )
  ).rows
  const labels: string[] = []
  for (const row of rows) {
    const parts: string[] = []
    for (const key of keys) {
      const value = row[key.column]
      if (value == null) continue
      const target = await pool.query<{ row: Record<string, unknown> }>(
        `SELECT row_to_json(t) AS row FROM public.${escapeIdentifier(key.target)} t WHERE t.${escapeIdentifier(key.targetColumn)}::text = $1 LIMIT 1`,
        [String(value)]
      )
      const name = target.rows[0] ? ownLabel(target.rows[0].row, key.target) : null
      if (name) parts.push(name)
    }
    labels.push(own(row) ?? (parts.length > 0 ? parts.join(" · ") : String(row.id)))
  }
  return labels
}

// A bare number ("9") gets its table in front: "Course 9".
function ownLabel(row: Record<string, unknown>, table: string): string | null {
  const pick = (test: RegExp) => {
    const key = Object.keys(row).find((k) => test.test(k) && row[k] != null && String(row[k]).trim() !== "")
    return key ? String(row[key]) : null
  }
  const found = pick(NAME) ?? pick(CODE)
  if (!found) return null
  const name = /^\d+$/.test(found.trim()) ? `${singular(table)} ${found.trim()}` : found
  return typeof row.session === "string" && row.session ? `${name} (${row.session})` : name
}

/** "Courses" -> "Course", "CourseSubjects" -> "Course subject". */
function singular(table: string): string {
  const words = table.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/ies$/, "y").replace(/s$/, "").toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
