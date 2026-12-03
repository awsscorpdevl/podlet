// Shared between EmbeddedDataTable (client-side) and page.tsx (server-
// side) - both need to turn a filter-by-value map + a search term into
// the one raw "clientConditions" string lib/query/request.ts's
// "CONDITION"+"client" handling accepts (passed straight through
// unchecked - a deliberate, known gap, see its own comment).

// A literal value embedded directly in condition text - backslashes
// first, so escaping the quote character doesn't get re-escaped by the
// backslash step after it.
export function escapeConditionLiteral(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}

// One OR-group per filtered field (multiple values = any of them), one
// OR-group across every known column for a search term, AND'd together.
// "columns" has to be the caller's own readable-column list - this
// guard path does no permission-aware expansion of its own (unlike the
// old, removed backend-side "SEARCH(term:[*])" handling), so a search
// scoped to the wrong columns is a caller bug, not something this
// function can catch.
export function buildClientConditions(filters: Record<string, string[]>, search: string, columns: string[]): string | undefined {
  const parts: string[] = []
  for (const [field, values] of Object.entries(filters)) {
    if (values.length === 0) {
      continue
    }
    const eqParts = values.map((value) => `${field} = "${escapeConditionLiteral(value)}"`)
    parts.push(eqParts.length > 1 ? `(${eqParts.join(" OR ")})` : eqParts[0])
  }
  if (search && columns.length > 0) {
    const literal = `"${escapeConditionLiteral(`%${search}%`)}"`
    const likeParts = columns.map((column) => `${column} LIKE ${literal}`)
    parts.push(likeParts.length > 1 ? `(${likeParts.join(" OR ")})` : likeParts[0])
  }
  return parts.length > 0 ? parts.join(" AND ") : undefined
}
