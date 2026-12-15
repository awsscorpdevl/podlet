import { getPool } from "@/lib/db/pool"

// A joined query (e.g. enrollments.get-with-details) lists every column of
// the tables it joins in an inner SELECT, and Postgres refuses the whole
// statement if the role may not read even one of them - so a role given only
// some Students columns (e.g. not Aadhaar) couldn't open the page at all.
//
// Before a statement runs as a group role, each column it may NOT read is
// swapped for an empty value of the same type - but only where it's a plain
// item of a SELECT list:
//   "S"."caste",              ->  NULL::"Students_caste_enum" AS "caste",
//   "AC"."code" AS "classCode" ->  NULL::text AS "classCode"
//   ("AC"."courseFee" - "SC"."discountOnFee") AS "net"  ->  NULL::integer AS "net"
// Anywhere else (a WHERE, a JOIN ... ON, inside a function) it's left as it
// is, so such a statement still fails exactly as before. It only ever
// hides values - nothing the role couldn't read before is shown.
// Searching / filtering on a hidden column then simply matches nothing.

type Hidden = Map<string, string> // column -> its type, e.g. "text"

/**
 * The statement with every unreadable column of a SELECT list made NULL, and
 * the names those empty columns come back under (for the page to leave out).
 */
export async function maskUnreadableColumns(
  sql: string,
  role: string,
  cache: Map<string, Promise<Hidden>> = new Map()
): Promise<{ sql: string; hidden: string[] }> {
  // "Alias" -> "Table", from FROM / JOIN "Table" [AS] "Alias".
  const aliases = new Map<string, string>()
  for (const match of sql.matchAll(/\b(?:FROM|JOIN)\s+(?:public\.)?"([^"]+)"\s+(?:AS\s+)?"([^"]+)"/gi)) {
    aliases.set(match[2], match[1])
  }
  let result = sql
  const masked = new Set<string>()
  for (const [alias, table] of aliases) {
    let pending = cache.get(table)
    if (!pending) {
      pending = hiddenColumns(table, role)
      cache.set(table, pending)
    }
    const hidden = await pending
    for (const [column, type] of hidden) {
      const ref = `"${escapeRegex(alias)}"\\."${escapeRegex(column)}"`
      // A worked-out value using it, in brackets and named:
      //   ("AC"."courseFee" - "SC"."discountOnFee") AS "x"  ->  NULL::type AS "x"
      result = result.replace(new RegExp(`\\([^(),]*${ref}[^(),]*\\)\\s+AS\\s+"([^"]+)"`, "g"), (_match, name: string) => {
        masked.add(name)
        return `NULL::${type} AS "${name}"`
      })
      // Already named:  "S"."caste" AS "x"  ->  NULL::type AS "x"
      result = result.replace(new RegExp(`${ref}\\s+AS\\s+"([^"]+)"`, "g"), (_match, name: string) => {
        masked.add(name)
        return `NULL::${type} AS "${name}"`
      })
      // A list item on its own: followed by "," or by the FROM that ends the list.
      result = result.replace(new RegExp(`${ref}(?=\\s*,|\\s+FROM\\b)`, "g"), () => {
        masked.add(column)
        return `NULL::${type} AS "${column.replace(/"/g, '""')}"`
      })
    }
  }
  return { sql: result, hidden: [...masked] }
}

async function hiddenColumns(table: string, role: string): Promise<Hidden> {
  const result = await getPool().query<{ name: string; type: string }>(
    `SELECT a.attname::text AS name, format_type(a.atttypid, a.atttypmod) AS type
       FROM pg_attribute a
      WHERE a.attrelid = to_regclass(format('public.%I', $1::text))
        AND a.attnum > 0 AND NOT a.attisdropped
        AND NOT has_column_privilege($2, a.attrelid, a.attnum, 'SELECT')`,
    [table, role]
  )
  return new Map(result.rows.map((row) => [row.name, row.type]))
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
