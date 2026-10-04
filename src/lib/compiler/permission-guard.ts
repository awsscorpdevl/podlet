import { permissionDb, type PermissionRecord } from "@/app/api/data/permission-db"

export interface SortField {
  field: string
  direction: string
}

// Extracts userId, looks up that user's permission record for the
// chunk being requested, and turns it into systemContext values the
// compiler already understands.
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

// The complete, closed set of requestNames this guard understands -
// kept internal (not part of applyInputTypeGuard's own public
// signature), so callers (route.ts) keep passing a plain string and
// need no change; narrowing happens inside the guard itself.
type RequestName = "get" | "create" | "update" | "delete" | "distinct-values" | "meta"

function isRequestName(value: string): value is RequestName {
  return (
    value === "get" ||
    value === "create" ||
    value === "update" ||
    value === "delete" ||
    value === "distinct-values" ||
    value === "meta"
  )
}

// A query's own declared "inputType" (see route.ts's ResourceQuery.
// inputType) is what drives this guard - no DSL strings, no requestName-
// shaped guesswork beyond the few genuinely requestName-level
// permission gates called out below.

// "source" says WHO is allowed to supply the value: "system" means the
// guard computes it from the caller's own permission record
// (permittedFields); "client" means it comes off the request body.
export type FieldSource = "client" | "system"

// DSL-shape tags (FIELD_LIST/CONDITION/SORTING/SORTING_LIST/FIELD/PAGE)
// name which kind of value this is, not a Postgres column type - scalar
// tags (TEXT/INTEGER/TEXT_LIST) are for create/update/delete fields.
// "SORTING" (one entry, always guard-derived - see applyInputTypeGuard's
// own "system" handling) and "SORTING_LIST" (several entries, always
// client-supplied) are deliberately separate tags, not one type with an
// array/non-array distinction left implicit. There's no separate tag
// for a coarse canCreate/canDelete gate or a per-field canUpdate check -
// those are requestName-level concerns (see applyInputTypeGuard's own
// "create"/"update" handling), not field shapes.
export type FieldType = "FIELD_LIST" | "CONDITION" | "SORTING" | "SORTING_LIST" | "PAGE" | "INTEGER" | "TEXT" | "TEXT_LIST" | "FIELD"

export interface FieldDefinition {
  type: FieldType
  variable: string
  source: FieldSource
  default?: string | number
  // Declarative, not a hardcoded per-field check in the guard body -
  // "create"'s own fields and "update"'s own "id" are both required,
  // for different reasons ("create" needs every field; "update" always
  // needs to know which row), but either way the dispatch loop below
  // enforces it the same generic way: missing + required throws, missing
  // + not required is silently skipped (partial update).
  required?: boolean
}

// Walks a query's own inputType entries by their own declared key (the
// key IS the request body field name, e.g. "sortBy") and dispatches
// purely on "source"/"type" - shapes handled: "FIELD_LIST"+"system"
// (permittedFields, computed from the user's own canRead columns,
// ignores the request body entirely), "SORTING_LIST"+"client" (several
// requested sort entries, each checked against canRead - sorting by a
// field you can't read would leak its relative ordering), "SORTING"+
// "system" (a single, guard-derived sort order - not independently
// client-supplied, always just "whichever FIELD-type entry this same
// query declares, ascending" - see "distinct-values"'s own "uniqueSort",
// needed since DISTINCT with LIMIT/OFFSET but no ORDER BY has no
// guaranteed row order between pages), "INTEGER"+"client" (a plain
// non-negative integer passthrough - "_limit"/"_offset" right now, both
// the same direct shape, no special page-to-offset math), "CONDITION"+
// "client" (a raw condition string, passed straight through with NO
// per-field canRead check - unlike SORTING_LIST, a client could
// reference an unreadable column here and it would silently compile and
// run, usable as a filter even though the column itself is never
// selected back - a known, accepted gap, not fixed), "FIELD"+"client"
// (which single column, e.g. "distinct-values"'s own target - unlike
// SORTING_LIST/CONDITION, an unreadable one is a hard error here, not a
// silent drop, since the whole request is about that one field),
// "TEXT"+"client" (a plain string passthrough - "create"'s own fields,
// and "update"'s own "id"/writable fields), and "TEXT_LIST"+"client"
// (same idea, several values - "delete"'s own bulk-capable "id").
// Neither TEXT nor TEXT_LIST does its own per-field permission check -
// "required" (see FieldDefinition) is the only thing generically
// enforced here; any actual canCreate/canUpdate/canDelete check is
// requestName-level, below. A query with no inputType (or none of these
// shapes) gets back an empty systemContext.
//
// "create"/"update"/"delete" are the requestNames this function
// special-cases, not field shapes:
// - "create": a coarse canCreate check (PermissionRecord has no
//   per-field "canCreate" the way it has per-field canUpdate - having
//   create permission at all already implies being able to supply every
//   field). Completeness (every field actually sent) is handled
//   generically instead, by marking each of "create"'s fields
//   "required" in its own inputType.
// - "update": checks canUpdate per field, but only for fields actually
//   sent (partial by design, an absent one is fine) and skipping "id"
//   itself (it's a target, not a value being written - its own
//   canUpdate is always false, since it's the primary key, so running
//   it through the same check would reject every update outright). "id"
//   being required is, again, just its own inputType entry saying so,
//   not special-cased here.
// - "delete": a coarse canDelete check, the same shape as "create"'s own
//   canCreate - PermissionRecord has no per-field "canDelete" either.
export function applyInputTypeGuard(
  chunkId: string,
  requestName: string,
  inputType: Record<string, FieldDefinition> | undefined,
  raw: Record<string, unknown>,
  headerUserId: string | null = null
): Record<string, unknown> {
  const userId = extractUserId(headerUserId, raw.userId as string | undefined)
  if (!userId) {
    throw new Error(`permission guard: no userId provided (send "x-user-id" header or a "userId")`)
  }

  const record = findPermission(chunkId, userId)
  if (!record) {
    throw new Error(`permission guard: no permission record for user "${userId}" on chunk "${chunkId}"`)
  }

  // This guard only ever knows how to handle exactly these 6 - anything
  // else (a typo, a made-up name) throws here rather than silently
  // falling through with no special treatment. Narrowing requestName to
  // this closed union (via the "value is RequestName" guard above) also
  // means the switch below can be made genuinely exhaustive - see its
  // own "never" default.
  if (!isRequestName(requestName)) {
    throw new Error(`permission guard: unknown requestName "${requestName}"`)
  }

  const readableFields = new Set(record.fields.filter((field) => field.canRead).map((field) => field.field))
  const systemContext: Record<string, unknown> = {}
  const entries = Object.entries(inputType ?? {})

  switch (requestName) {
    case "create":
      if (!record.canCreate) {
        throw new Error(`permission guard: user "${userId}" cannot create on chunk "${chunkId}"`)
      }
      break
    case "delete":
      if (!record.canDelete) {
        throw new Error(`permission guard: user "${userId}" cannot delete on chunk "${chunkId}"`)
      }
      break
    case "update":
      for (const [key, definition] of entries) {
        if (key === "id" || definition.source !== "client" || definition.type !== "TEXT") {
          continue
        }
        const requested = raw[key]
        if (typeof requested === "undefined") {
          continue
        }
        const entry = record.fields.find((field) => stripFieldAlias(field.field) === key)
        if (!entry || !entry.canUpdate) {
          throw new Error(`permission guard: user "${userId}" cannot update field "${key}" on chunk "${chunkId}"`)
        }
      }
      break
    // No guard-level gate of their own - "get"/"distinct-values" are
    // governed entirely by their own inputType entries (permittedFields,
    // per-field FIELD checks, etc.), and "meta" takes no guarded input
    // at all.
    case "get":
    case "distinct-values":
    case "meta":
      break
    default: {
      const unhandled: never = requestName
      throw new Error(`permission guard: unhandled requestName "${unhandled}"`)
    }
  }

  // "variable" is the compiled pipeline's own token, e.g. "_sortBy" for
  // "{{_sortBy}}" - but resolveVariable (compiler.ts) strips a leading
  // "_" before looking the value up in systemContext (that's the "this
  // name is optional" marker, not part of the lookup key itself), so
  // this guard has to write it the same stripped way or the compiled
  // chunk would never find what's set here.
  function systemContextKeyFor(definition: FieldDefinition): string {
    return definition.variable.startsWith("_") ? definition.variable.slice(1) : definition.variable
  }

  // A switch on "type" alone (not the "source && type" pair the old
  // if-chain checked) - each case still checks "source" itself where it
  // matters, preserving the exact old behavior for a mismatched source
  // (silently does nothing, same as the old chain falling through every
  // if). What a switch buys over that chain is the "never" default
  // below: every FieldType member needs its own case, so adding a new
  // one without handling it here is a compile error, not a silent
  // no-op.
  for (const [key, definition] of entries) {
    const systemContextKey = systemContextKeyFor(definition)

    switch (definition.type) {
      case "FIELD_LIST":
        if (definition.source === "system") {
          systemContext[systemContextKey] = Array.from(readableFields).join(",")
        }
        continue
      case "SORTING_LIST": {
        if (definition.source !== "client") {
          continue
        }
        const requested = raw[key]
        if (!Array.isArray(requested)) {
          continue
        }
        const allowed = (requested as SortField[]).filter((entry) => readableFields.has(entry.field))
        if (allowed.length > 0) {
          systemContext[systemContextKey] = allowed.map((entry) => `${entry.field}:${entry.direction}`).join(",")
        }
        continue
      }
      case "INTEGER": {
        if (definition.source !== "client") {
          continue
        }
        const requested = raw[key]
        if (typeof requested === "number" && Number.isInteger(requested) && requested >= 0) {
          systemContext[systemContextKey] = requested
        }
        continue
      }
      case "CONDITION": {
        if (definition.source !== "client") {
          continue
        }
        const requested = raw[key]
        if (typeof requested === "string" && requested.trim().length > 0) {
          systemContext[systemContextKey] = requested
        }
        continue
      }
      case "FIELD": {
        if (definition.source !== "client") {
          continue
        }
        const requested = raw[key]
        if (typeof requested !== "string") {
          continue
        }
        if (!readableFields.has(requested)) {
          throw new Error(`permission guard: field "${requested}" is not readable`)
        }
        systemContext[systemContextKey] = requested
        continue
      }
      case "TEXT": {
        if (definition.source !== "client") {
          continue
        }
        const requested = raw[key]
        if (typeof requested !== "string") {
          if (definition.required) {
            throw new Error(`permission guard: "${requestName}" requires "${key}"`)
          }
          continue
        }
        systemContext[systemContextKey] = requested
        continue
      }
      case "TEXT_LIST": {
        if (definition.source !== "client") {
          continue
        }
        const requested = raw[key]
        if (!Array.isArray(requested) || requested.length === 0) {
          if (definition.required) {
            throw new Error(`permission guard: "${requestName}" requires "${key}"`)
          }
          continue
        }
        systemContext[systemContextKey] = requested
        continue
      }
      // Always "system"-derived, resolved in the second pass below
      // (needs this same query's already-resolved "FIELD" entry) - not
      // handled in this first pass.
      case "SORTING":
        continue
      // Unused - "page" is a plain "INTEGER" passthrough now (see
      // FieldType's own comment); kept in the union, reserved.
      case "PAGE":
        continue
      default: {
        const unhandled: never = definition.type
        throw new Error(`permission guard: unhandled FieldType "${unhandled}"`)
      }
    }
  }

  // Second pass: "SORTING"+"system" needs another entry's own already-
  // resolved value (whichever "FIELD"-type entry this same query
  // declares), so it runs after the first pass has had a chance to
  // resolve that field, rather than depending on inputType's own
  // (incidental) key order.
  for (const [, definition] of entries) {
    if (definition.source !== "system" || definition.type !== "SORTING") {
      continue
    }
    const fieldEntry = entries.find(([, d]) => d.type === "FIELD")
    const fieldValue = fieldEntry ? systemContext[systemContextKeyFor(fieldEntry[1])] : undefined
    if (typeof fieldValue === "string") {
      systemContext[systemContextKeyFor(definition)] = `${fieldValue}:asc`
    }
  }

  return systemContext
}

// FieldPermission.field is stored "alias.column" (matches the exact
// shape "permittedFields" already needs for its own alias-qualified
// column refs - see permission-db.ts's own comment). CREATE/UPDATE's
// "field:value" DSL never uses that shape though - those field names
// resolve straight to a chunk's own "{{name}}" variables, which can't
// contain a "." - so they're always bare column names. This strips the
// alias back off so either side can be compared against the other
// without every caller re-deriving it.
function stripFieldAlias(field: string): string {
  const dotIndex = field.lastIndexOf(".")
  return dotIndex === -1 ? field : field.slice(dotIndex + 1)
}

// What a "meta" (GET) request hands back alongside a chunk's own
// column metadata - not query-shaping like applyInputTypeGuard's
// result, just a plain description of what THIS user is allowed to do
// on THIS chunk, so a frontend building a create/update form knows
// which fields to even offer without guessing from a failed write.
export interface FieldPermissionSummary {
  field: string
  canRead: boolean
  canUpdate: boolean
}

export interface PermissionSummary {
  canCreate: boolean
  canDelete: boolean
  fields: FieldPermissionSummary[]
}

// Same userId resolution (header or raw param) and same "fail closed"
// rule as applyInputTypeGuard - a metadata request for a chunk you
// have no permission record for shouldn't quietly describe one either.
export function getPermissionSummary(chunkId: string, rawUserId: string | undefined, headerUserId: string | null = null): PermissionSummary {
  const userId = extractUserId(headerUserId, rawUserId)
  if (!userId) {
    throw new Error(`permission guard: no userId provided (send "x-user-id" header or a "userId")`)
  }
  const record = findPermission(chunkId, userId)
  if (!record) {
    throw new Error(`permission guard: no permission record for user "${userId}" on chunk "${chunkId}"`)
  }
  return {
    canCreate: record.canCreate,
    canDelete: record.canDelete,
    // Stripped back to a bare column name (see stripFieldAlias) - a
    // frontend matches this against metadata.columns[].column (also
    // bare, since that's what CREATE/UPDATE's own DSL needs), not
    // against the "alias.column" shape this is stored in.
    fields: record.fields.map((field) => ({ field: stripFieldAlias(field.field), canRead: field.canRead, canUpdate: field.canUpdate })),
  }
}
