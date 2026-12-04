// The table page's "filter" URL param - "FILTER(AC.session:[2025-2026],S.gender:[Male,Female])":
// each field with the values it must be one of. Read and written in one
// place (column dropdowns, session tabs, the server page), so they always agree.

export type FilterMap = Record<string, string[]>

/** "FILTER(field:[v1,v2],field2:[v3])" -> { field: [v1, v2], field2: [v3] }. */
export function parseFilterParam(raw: string | null | undefined): FilterMap {
  const match = raw?.match(/^FILTER\((.*)\)$/i)
  const body = match ? match[1].trim() : ""
  if (!body) {
    return {}
  }
  // Split on "," - but not on the commas INSIDE a field's own "[...]" list.
  const entries: string[] = []
  let depth = 0
  let current = ""
  for (const ch of body) {
    if (ch === "[") depth++
    if (ch === "]") depth--
    if (ch === "," && depth === 0) {
      entries.push(current)
      current = ""
      continue
    }
    current += ch
  }
  if (current.trim().length > 0) {
    entries.push(current)
  }

  const result: FilterMap = {}
  for (const entry of entries) {
    const colonIndex = entry.indexOf(":")
    if (colonIndex === -1) continue
    const field = entry.slice(0, colonIndex).trim()
    const listMatch = entry.slice(colonIndex + 1).trim().match(/^\[(.*)\]$/)
    if (!field || !listMatch) continue
    result[field] = listMatch[1]
      .split(",")
      .map((value) => value.trim())
      .filter((value) => value.length > 0)
  }
  return result
}

/** The other direction; null when nothing is filtered. */
export function serializeFilterParam(filters: FilterMap): string | null {
  const entries = Object.entries(filters).filter(([, values]) => values.length > 0)
  return entries.length > 0 ? `FILTER(${entries.map(([field, values]) => `${field}:[${values.join(",")}]`).join(",")})` : null
}

/**
 * The URL params with one field's filter replaced (empty values = that
 * field unfiltered), back on page 1 - every other param (sort, search,
 * limit, other fields' filters) kept as it was.
 */
export function withFieldFilter(current: { toString(): string }, field: string, values: string[]): URLSearchParams {
  const params = new URLSearchParams(current.toString())
  const filters = parseFilterParam(params.get("filter"))
  if (values.length > 0) {
    filters[field] = values
  } else {
    delete filters[field]
  }
  const serialized = serializeFilterParam(filters)
  if (serialized) {
    params.set("filter", serialized)
  } else {
    params.delete("filter")
  }
  params.set("page", "PAGE(1)")
  return params
}
