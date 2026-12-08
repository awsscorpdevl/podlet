import { getPool } from "@/lib/db/pool"
import { hiddenColumns, isBlockedTable } from "./protected-tables"

// A table's columns, straight from the database (no stored metadata), and
// which of them a caller may read - the database's own answer for their
// group role (has_column_privilege). The owner (role null) may read all.

/** Column names of a public table, in table order. [] if there's no such table. */
export async function tableColumns(table: string): Promise<string[]> {
  const result = await getPool().query<{ name: string }>(
    `SELECT a.attname::text AS name
       FROM pg_attribute a
      WHERE a.attrelid = to_regclass(format('public.%I', $1::text))
        AND a.attnum > 0 AND NOT a.attisdropped
      ORDER BY a.attnum`,
    [table]
  )
  return result.rows.map((row) => row.name)
}

/**
 * The columns of `table` the role may SELECT (role null = the owner: all of
 * them) - never a protected table's hidden ones (e.g. User.passwordHash), and
 * none of a blocked table (see protected-tables.ts). Every column field of a
 * request (list, sort, filter, search, distinct values) is checked against it.
 */
export async function readableColumns(table: string, role: string | null): Promise<string[]> {
  if (isBlockedTable(table)) return []
  const hidden = hiddenColumns(table)
  const visible = (columns: string[]) => columns.filter((column) => !hidden.includes(column))
  if (role === null) return visible(await tableColumns(table))
  const result = await getPool().query<{ name: string }>(
    `SELECT a.attname::text AS name
       FROM pg_attribute a
      WHERE a.attrelid = to_regclass(format('public.%I', $1::text))
        AND a.attnum > 0 AND NOT a.attisdropped
        AND has_column_privilege($2, a.attrelid, a.attnum, 'SELECT')
      ORDER BY a.attnum`,
    [table, role]
  )
  return visible(result.rows.map((row) => row.name))
}
