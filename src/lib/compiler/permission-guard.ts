import { permissionDb, type PermissionRecord } from "@/app/api/data/permission-db"

// The guard doesn't care whether these came off a query string or a
// JSON body - each route decides that, and just hands the guard plain
// strings in this shape (same "KEYWORD(...)" text the guard already
// expects for sort/limit/page/filter). Keeping the guard decoupled from
// NextRequest/the request's own transport lets a GET-style route (query
// string) and a POST-style route (JSON body) share the exact same
// permission logic.
export interface GuardRawParams {
  userId?: string
  sort?: string
  limit?: string
  page?: string
  filter?: string
  field?: string
  search?: string
}

// Extracts userId, looks up that user's permission record for the
// chunk being requested, and turns it into systemContext values the
// compiler already understands. Only "canRead" is enforced right now
// (drives "permittedFields") - canCreate/canDelete/per-field canUpdate
// are stored on the record and passed through, but nothing in this
// guard (or the routes calling it yet) rejects a request based on
// them. That's a deliberate, known scope limit for this first version,
// not an oversight.
//
// STUB: there's no real auth wired up in this route yet, so userId
// comes from a header or the raw params instead of a session - same
// caveat as every other "{{name}}" value this route file already
// flags.
function extractUserId(headerUserId: string | null, rawUserId: string | undefined): string | undefined {
  return headerUserId ?? rawUserId ?? undefined
}

function findPermission(chunkId: string, userId: string): PermissionRecord | undefined {
  return permissionDb.records.find((record) => record.chunkId === chunkId && record.userId === userId)
}

// "SORT(field:direction,field:direction)" - what the frontend sends to
// ask for a specific sort order (same "field:direction" shape the
// compiler's own SORTING(...) uses, but parsed here independently -
// this is about what the CLIENT is allowed to request, a permission
// concern, not a SQL-generation one). Direction defaults to "asc" if
// omitted, same as the compiler's own SORTING grammar.
function parseSortParam(raw: string): { field: string; direction: string }[] {
  const match = raw.trim().match(/^SORT\((.*)\)$/i)
  if (!match) {
    throw new Error(`permission guard: "sort" must look like "SORT(field:direction,...)", got "${raw}"`)
  }
  const body = match[1].trim()
  if (body.length === 0) {
    return []
  }
  return body.split(",").map((entry) => {
    const [field, direction] = entry.split(":").map((part) => part.trim())
    if (!field) {
      throw new Error(`permission guard: "sort" has an empty field name in "${entry}"`)
    }
    return { field, direction: (direction || "asc").toLowerCase() }
  })
}

// Filters the requested sort fields down to only the ones this user
// can actually read - sorting by a field you can't see would leak its
// relative ordering even though its value never appears in the output
// - then re-formats the allowed subset into the exact "field:
// direction,..." text the compiler's own dynamic SORTING variable
// already expects. A field the caller asked to sort by but isn't
// allowed to read is silently dropped, not an error - the caller's own
// UI shouldn't have offered it, but a stale client isn't a reason to
// fail the whole request. Returns undefined (not an empty string) when
// nothing was requested or nothing requested survived filtering, so
// "_sortBy"'s own declared default still applies untouched.
function buildPermittedSort(record: PermissionRecord, rawSortParam: string | null): string | undefined {
  if (!rawSortParam) {
    return undefined
  }
  const requested = parseSortParam(rawSortParam)
  const readableFields = new Set(record.fields.filter((field) => field.canRead).map((field) => field.field))
  const allowed = requested.filter((entry) => readableFields.has(entry.field))
  if (allowed.length === 0) {
    return undefined
  }
  return allowed.map((entry) => `${entry.field}:${entry.direction}`).join(",")
}

// A guard-level safety cap, not a per-user permission - nothing in
// PermissionRecord distinguishes "how many rows at once" per user yet,
// so this is a single ceiling for everyone, purely to stop "?limit=
// LIMIT(999999)" from dumping the whole table in one request.
const MAX_LIMIT = 100

// "LIMIT(n)" - page size. Clamped to MAX_LIMIT rather than rejected
// outright, same "don't fail the whole request over a client asking
// for more than it's allowed" spirit as buildPermittedSort dropping
// disallowed sort fields instead of erroring.
function parseLimitParam(raw: string | null): number | undefined {
  if (!raw) {
    return undefined
  }
  const match = raw.trim().match(/^LIMIT\((\d+)\)$/i)
  if (!match) {
    throw new Error(`permission guard: "limit" must look like "LIMIT(n)", got "${raw}"`)
  }
  const value = Number(match[1])
  if (value < 1) {
    throw new Error(`permission guard: "limit" must be a positive number`)
  }
  return Math.min(value, MAX_LIMIT)
}

// "PAGE(n)" - a 1-based page number, not an offset directly: the
// caller shouldn't need to know the page size to ask for "page 2," so
// this is only ever converted to an offset once the actual limit being
// used is known (see buildPagination below).
function parsePageParam(raw: string | null): number | undefined {
  if (!raw) {
    return undefined
  }
  const match = raw.trim().match(/^PAGE\((\d+)\)$/i)
  if (!match) {
    throw new Error(`permission guard: "page" must look like "PAGE(n)", got "${raw}"`)
  }
  const value = Number(match[1])
  if (value < 1) {
    throw new Error(`permission guard: "page" must be 1 or greater`)
  }
  return value
}

// "page" is meaningless without knowing the page size, and this guard
// won't guess at the chunk's own declared default (that would couple
// it to compiler.ts's VARIABLES(...) defaults) - so "page" requires
// "limit" to be sent alongside it.
function buildPagination(rawLimit: string | null, rawPage: string | null): { limit?: number; offset?: number } {
  const limit = parseLimitParam(rawLimit)
  const page = parsePageParam(rawPage)

  if (typeof page !== "undefined" && typeof limit === "undefined") {
    throw new Error(`permission guard: "page" requires "limit" to also be sent (its page size), e.g. "?limit=LIMIT(10)&page=PAGE(2)"`)
  }

  const result: { limit?: number; offset?: number } = {}
  if (typeof limit !== "undefined") {
    result.limit = limit
  }
  if (typeof page !== "undefined" && typeof limit !== "undefined") {
    result.offset = (page - 1) * limit
  }
  return result
}

// "FILTER(field:[v1,v2],field:[v3,v4])" - what the frontend sends to
// ask for specific field values, one value-list per field. Splitting
// entries on "," has to skip commas that are INSIDE a field's own
// "[...]" list, unlike SORT's simpler comma-separated pairs.
function parseFilterParam(raw: string): { field: string; values: string[] }[] {
  const match = raw.trim().match(/^FILTER\((.*)\)$/i)
  if (!match) {
    throw new Error(`permission guard: "filter" must look like "FILTER(field:[v1,v2],...)", got "${raw}"`)
  }
  const body = match[1].trim()
  if (body.length === 0) {
    return []
  }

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

  return entries.map((entry) => {
    const colonIndex = entry.indexOf(":")
    const field = colonIndex === -1 ? "" : entry.slice(0, colonIndex).trim()
    const listMatch = colonIndex === -1 ? null : entry.slice(colonIndex + 1).trim().match(/^\[(.*)\]$/)
    if (!field || !listMatch) {
      throw new Error(`permission guard: "filter" entry "${entry.trim()}" must look like "field:[v1,v2]"`)
    }
    const values = listMatch[1]
      .split(",")
      .map((value) => value.trim())
      .filter((value) => value.length > 0)
    return { field, values }
  })
}

// Filters the requested fields down to only the ones this user can
// actually read (filtering by a field you can't see would leak
// whether a row matches it, same reasoning as buildPermittedSort), then
// builds a dynamic CONDITION fragment out of the allowed ones -
// "field IN {{_filterValueN}}" per field, AND'd together - plus the
// actual value-list variables it references. A field that isn't
// allowed, or was requested with an empty value list, is silently
// dropped, not an error. Returns an empty object (not a "fieldFilter"
// key at all) when nothing survives, so the chunk's own bare
// "{{_fieldFilter}}" dynamic term - declared optional, no default -
// simply drops out of the query, same mechanism as an unsent
// "roleCondition" would.
function buildPermittedFilter(record: PermissionRecord, rawFilterParam: string | null): Record<string, unknown> {
  if (!rawFilterParam) {
    return {}
  }
  const requested = parseFilterParam(rawFilterParam)
  const readableFields = new Set(record.fields.filter((field) => field.canRead).map((field) => field.field))
  const allowed = requested.filter((entry) => readableFields.has(entry.field) && entry.values.length > 0)
  if (allowed.length === 0) {
    return {}
  }

  const result: Record<string, unknown> = {}
  const conditionParts = allowed.map((entry, index) => {
    const variableName = `filterValue${index}`
    result[variableName] = entry.values
    return `${entry.field} IN {{_${variableName}}}`
  })
  result.fieldFilter = conditionParts.join(" AND ")
  return result
}

// "SEARCH(term:[*])" or "SEARCH(term:[field])" - a free-text search,
// scoped to either every field this user can read ("*") or one
// specific field.
function parseSearchParam(raw: string): { term: string; field: string } {
  const match = raw.trim().match(/^SEARCH\((.*)\)$/i)
  const colonIndex = match ? match[1].indexOf(":") : -1
  const term = colonIndex > 0 ? match![1].slice(0, colonIndex).trim() : ""
  const bracketMatch = colonIndex > 0 ? match![1].slice(colonIndex + 1).trim().match(/^\[(.*)\]$/) : null
  const field = bracketMatch ? bracketMatch[1].trim() : ""
  if (!term || !field) {
    throw new Error(`permission guard: "search" must look like "SEARCH(term:[*])" or "SEARCH(term:[field])", got "${raw}"`)
  }
  return { term, field }
}

// Builds a dynamic CONDITION fragment for a SEARCH request, scoped to
// only the fields this user can read - "*" searches every readable
// field (an OR-group, one LIKE per field - see OrGroupNode in
// compiler.ts), a specific field searches just that one. An unreadable
// or unknown scoped field drops the whole search silently, same
// reasoning as buildPermittedSort/buildPermittedFilter (a stale client
// asking to search a field it can no longer see isn't a reason to fail
// the request). Returns an empty object (no "searchCondition" key) when
// nothing survives, so the chunk's own bare "{{_searchCondition}}" -
// declared optional, no default - drops out cleanly.
function buildPermittedSearch(record: PermissionRecord, rawSearchParam: string | undefined): Record<string, unknown> {
  if (!rawSearchParam) {
    return {}
  }
  const { term, field } = parseSearchParam(rawSearchParam)
  const readableFields = record.fields.filter((f) => f.canRead).map((f) => f.field)

  const fields = field === "*" ? readableFields : readableFields.includes(field) ? [field] : []
  if (fields.length === 0) {
    return {}
  }

  const conditionParts = fields.map((f) => `${f} LIKE {{_searchTerm}}`)
  return {
    searchCondition: conditionParts.length > 1 ? `(${conditionParts.join(" OR ")})` : conditionParts[0],
    searchTerm: `%${term}%`,
  }
}

// Fail closed: no userId, or no matching record, means no permission -
// "missing" and "full access" must never look the same, the same
// principle CodeGeneration's own required "{{name}}" variables already
// enforce.
export function applyPermissionGuard(chunkId: string, raw: GuardRawParams, headerUserId: string | null = null): Record<string, unknown> {
  const userId = extractUserId(headerUserId, raw.userId)
  if (!userId) {
    throw new Error(`permission guard: no userId provided (send "x-user-id" header or a "userId")`)
  }

  const record = findPermission(chunkId, userId)
  if (!record) {
    throw new Error(`permission guard: no permission record for user "${userId}" on chunk "${chunkId}"`)
  }

  const permittedFields = record.fields
    .filter((field) => field.canRead)
    .map((field) => field.field)
    .join(",")

  const result: Record<string, unknown> = {
    permittedFields,
    canCreate: record.canCreate,
    canDelete: record.canDelete,
  }

  const sortBy = buildPermittedSort(record, raw.sort ?? null)
  if (typeof sortBy !== "undefined") {
    result.sortBy = sortBy
  }

  const { limit, offset } = buildPagination(raw.limit ?? null, raw.page ?? null)
  if (typeof limit !== "undefined") {
    result.limit = limit
  }
  if (typeof offset !== "undefined") {
    result.offset = offset
  }

  Object.assign(result, buildPermittedFilter(record, raw.filter ?? null))
  Object.assign(result, buildPermittedSearch(record, raw.search))

  // "field" - which single field to fetch unique values for. Unlike
  // SORT/FILTER (where an unreadable field is just dropped from an
  // otherwise-complete request), this request is ENTIRELY about the
  // one field, so there's no sensible silent fallback - an unreadable
  // (or unknown) field is a hard error here.
  const rawField = raw.field
  if (rawField) {
    const entry = record.fields.find((field) => field.field === rawField)
    if (!entry || !entry.canRead) {
      throw new Error(`permission guard: field "${rawField}" is not readable`)
    }
    result.uniqueField = rawField
    // DISTINCT with LIMIT/OFFSET but no ORDER BY has no guaranteed row
    // order between separate paginated calls - without this, the same
    // value can show up on more than one page (duplicate React keys on
    // the frontend). Always sort by the same field being fetched.
    result.uniqueSort = `${rawField}:asc`
  }

  return result
}
