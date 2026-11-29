import type { ResourceTableMetadata } from "@/app/api/dynamic-api/[backendId]/route"

export interface SortField {
  field: string
  direction: string
}

// Was permission-db.ts's own static, hardcoded, single-demo-user table -
// now built live, per request, from a user's own RoleAssignment ->
// TableAccess -> FieldAccess rows (see live-permission.ts's own
// fetchPermissionRecord). Kept as the exact same shape so nothing below
// has to change how it READS a record, only where route.ts gets one from
// before calling in here. "field" is "alias.column" (e.g. "U.email"),
// matching "permittedFields"'s own alias-qualified column refs.
export interface FieldPermission {
  field: string
  canRead: boolean
  canUpdate: boolean
}

export interface PermissionRecord {
  chunkId: string
  userId: string
  canCreate: boolean
  canDelete: boolean
  fields: FieldPermission[]
}

// The one precedence rule every capability check (coarse create/
// delete, per-field read/update) now goes through:
//   1. A chunk-level override (metadata's own canCreate/canDelete, or
//      a column's own canRead/canUpdate) wins outright whenever it's
//      not null - for an owner AND a normal user alike. This is the
//      chunk's own "DNA" - an architecture-level fact no per-user data
//      can contradict.
//   2. Absent an override, an owner is simply permitted - immune to
//      whatever the local PermissionRecord says, or whether one even
//      exists.
//   3. Absent an override and not an owner, a normal user with no
//      PermissionRecord at all is denied outright (the chunk stays
//      hidden) - this is the existing "fail closed" behavior, just
//      now conditional on ownership.
//   4. Otherwise (normal user, record exists), the record's own value
//      decides.
function resolveCapability(
  override: boolean | null | undefined,
  recordValue: boolean | undefined,
  isOwner: boolean,
  hasRecord: boolean
): boolean {
  if (override !== null && override !== undefined) {
    return override
  }
  if (isOwner) {
    return true
  }
  if (!hasRecord) {
    return false
  }
  return recordValue ?? false
}

// Per-field version of resolveCapability - looks up both sides (the
// chunk's own column override, the per-user record's own field entry)
// by the SAME bare column name (e.g. "email"), not the "alias.column"
// shape PermissionRecord.fields itself is stored under (see
// stripFieldAlias's own comment).
function resolveFieldCapability(
  bareColumn: string,
  capability: "canRead" | "canUpdate",
  metadata: ResourceTableMetadata | undefined,
  record: PermissionRecord | undefined,
  isOwner: boolean
): boolean {
  const override = metadata?.columns.find((column) => column.column === bareColumn)?.[capability] ?? null
  const recordEntry = record?.fields.find((field) => stripFieldAlias(field.field) === bareColumn)
  return resolveCapability(override, recordEntry?.[capability], isOwner, Boolean(record))
}

// A fixed, CRUD-shaped vocabulary (route.ts's own ResourceQuery.
// requiredCapabilities) - the coarse capability(ies) a query needs,
// normally whatever it declares itself, so a new derived query can need
// "canCreate", "canDelete", or both, without this guard ever having to
// recognize its requestName. Absent ENTIRELY (undefined - every already-
// synced chunk's generated create/delete queries predate this field)
// falls back to the old by-name defaults - requestName "create" implies
// "canCreate", "delete" implies "canDelete", anything else implies
// nothing (the same as declaring "none" explicitly). An EXPLICITLY empty
// array is deliberately NOT treated the same as "undefined" here - see
// applyInputTypeGuard's own check, which blocks it outright instead of
// falling through to this function at all.
function capabilitiesFor(
  requestName: string,
  declared: ("canCreate" | "canRead" | "canUpdate" | "canDelete" | "none")[] | undefined
): ("canCreate" | "canRead" | "canUpdate" | "canDelete" | "none")[] {
  if (declared !== undefined) {
    return declared
  }
  if (requestName === "create") {
    return ["canCreate"]
  }
  if (requestName === "delete") {
    return ["canDelete"]
  }
  return []
}

// Resolves one named capability for the current precedence rule
// (resolveCapability's own comment). Only "canCreate"/"canDelete" carry
// an actual coarse, whole-chunk check right now - "canRead"/"canUpdate"
// are reserved (this system's read/update permissions are inherently
// per-field, see ResourceColumnMetadata's own canRead/canUpdate, so
// there's no whole-chunk equivalent to check yet) and "none" is an
// explicit no-op - both just pass.
function resolveNamedCapability(
  capability: "canCreate" | "canRead" | "canUpdate" | "canDelete" | "none",
  metadata: ResourceTableMetadata | undefined,
  record: PermissionRecord | undefined,
  isOwner: boolean
): boolean {
  if (capability === "canCreate") {
    return resolveCapability(metadata?.canCreate ?? null, record?.canCreate, isOwner, Boolean(record))
  }
  if (capability === "canDelete") {
    return resolveCapability(metadata?.canDelete ?? null, record?.canDelete, isOwner, Boolean(record))
  }
  return true
}

// Whether this user may run a query at all on its own chunk - the same
// coarse checks applyInputTypeGuard starts with (including "an explicitly
// empty requiredCapabilities blocks everyone"), without the per-field ones,
// which depend on what a request actually sends. For route.ts's GET, so a
// frontend can hide what the user can't use.
export function meetsCapabilities(
  requestName: string,
  requiredCapabilities: ("canCreate" | "canRead" | "canUpdate" | "canDelete" | "none")[] | undefined,
  metadata: ResourceTableMetadata | undefined,
  record: PermissionRecord | undefined,
  isOwner: boolean
): boolean {
  if ((!record && !isOwner) || (requiredCapabilities !== undefined && requiredCapabilities.length === 0)) {
    return false
  }
  return capabilitiesFor(requestName, requiredCapabilities).every((capability) =>
    resolveNamedCapability(capability, metadata, record, isOwner)
  )
}

// Another chunk a query also touches (route.ts's ResourceQuery.
// alsoRequires) - e.g. students' "create-with-class" also inserts
// StudentClass rows, so it needs canCreate on "student-class" too, not just
// on "students". "canCreate"/"canDelete" are whole-chunk checks; "canRead"/
// "canUpdate" are per-field in this system, so they name the exact columns
// ("fields", bare names) that must each be readable/updatable.
export interface QueryRequirement {
  chunk: string
  capability: "canCreate" | "canRead" | "canUpdate" | "canDelete"
  fields?: string[]
}

// Whether this user meets one requirement on that other chunk - "metadata"
// and "record" are THAT chunk's, fetched by route.ts. Same precedence rule
// as everything else here (resolveCapability), and the same fail-closed
// rule: a normal user with no record on that chunk meets nothing. A
// canRead/canUpdate requirement naming no fields is a misconfigured query,
// so it fails rather than passing silently.
export function meetsRequirement(
  requirement: QueryRequirement,
  metadata: ResourceTableMetadata | undefined,
  record: PermissionRecord | undefined,
  isOwner: boolean
): boolean {
  if (!record && !isOwner) {
    return false
  }
  if (requirement.capability === "canCreate" || requirement.capability === "canDelete") {
    return resolveNamedCapability(requirement.capability, metadata, record, isOwner)
  }
  const fields = requirement.fields ?? []
  return (
    fields.length > 0 &&
    fields.every((field) => resolveFieldCapability(field, requirement.capability as "canRead" | "canUpdate", metadata, record, isOwner))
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
// "ROW_LIST" is a list of whole rows (bulk create) - each row is checked
// field-by-field against the definition's own "itemFields", exactly the
// way a single "create" checks its own top-level "TEXT" fields.
export type FieldType = "FIELD_LIST" | "CONDITION" | "SORTING" | "SORTING_LIST" | "PAGE" | "INTEGER" | "TEXT" | "TEXT_LIST" | "FIELD" | "ROW_LIST"

// A "TEXT"+"client" field can declare one of these to take itself out
// of the client's hands entirely, regardless of what's sent (or not
// sent) in the request body:
//   - "SET_SYSTEM_CURRENT_TIMESTAMPZ": ignore the client's value (if
//     any) and use this server's own current time instead - for a
//     column like "createdAt"/"updatedAt" that should always be
//     system-authored, not client-supplied.
//   - "DROP_USER_VALUE": ignore the client's value (if any) and don't
//     set anything at all - for a column the system manages some OTHER
//     way (a DB default/trigger, or simply "never touched by this
//     request"), where sending a stray value should be silently
//     harmless rather than an error.
// Either way, the whole point is "never let the client's own value (or
// lack of one) decide this field's outcome" - see applyInputTypeGuard's
// own "update" per-field canUpdate loop, which skips its permission
// check for exactly this reason: a value that's never taken from the
// client needs no permission to not-be-taken.
export type FieldAction = "SET_SYSTEM_CURRENT_TIMESTAMPZ" | "DROP_USER_VALUE"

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
  actionBeforeSetValue?: FieldAction
  // "ROW_LIST" only. "itemFields" is one row's own field rules - the same
  // shape as a single "create"'s own top-level inputType ("TEXT" entries
  // only, for now); any key a row sends that isn't listed here is dropped.
  // "maxItems" is authored on the query, never client-supplied - absent
  // falls back to DEFAULT_ROW_LIST_MAX_ITEMS, and it's always capped at
  // HARD_ROW_LIST_MAX_ITEMS regardless of what the query says.
  itemFields?: Record<string, FieldDefinition>
  maxItems?: number
}

const DEFAULT_ROW_LIST_MAX_ITEMS = 500
const HARD_ROW_LIST_MAX_ITEMS = 5000

// The real row cap for one "ROW_LIST" - shared with route.ts's GET, so a
// frontend is told the exact same limit this guard will enforce.
export function effectiveMaxItems(definition: FieldDefinition): number {
  return Math.min(definition.maxItems ?? DEFAULT_ROW_LIST_MAX_ITEMS, HARD_ROW_LIST_MAX_ITEMS)
}

export interface RowError {
  row: number
  field: string
  error: string
}

// Thrown (instead of a plain Error) when a "ROW_LIST" has one or more bad
// rows - carries every problem found, not just the first, so route.ts can
// hand the whole list back for an upload preview to highlight.
export class RowListValidationError extends Error {
  constructor(
    public readonly field: string,
    public readonly rowErrors: RowError[]
  ) {
    super(`permission guard: "${field}" has ${rowErrors.length} invalid row(s)`)
  }
}

// One "TEXT"+"client" field's outcome - shared by a top-level "TEXT"
// entry and every "ROW_LIST" row's own fields, so a bulk row can never be
// checked differently from a single create. Neither action looks at
// "requested" at all, by design - the whole point is that the client's
// own value (sent or not) never decides this field's outcome, so
// "required" is moot too.
function resolveTextField(definition: FieldDefinition, requested: unknown): { value?: string; missingRequired?: boolean } {
  if (definition.actionBeforeSetValue === "SET_SYSTEM_CURRENT_TIMESTAMPZ") {
    return { value: new Date().toISOString() }
  }
  if (definition.actionBeforeSetValue === "DROP_USER_VALUE") {
    return {}
  }
  if (typeof requested !== "string") {
    return { missingRequired: Boolean(definition.required) }
  }
  return { value: requested }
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
// Permission checks follow what a query declares (requiredCapabilities,
// falling back to the requestName for older chunks - capabilitiesFor):
// - canCreate: a coarse whole-chunk check, plus canUpdate on every field
//   actually sent (PermissionRecord has no per-field "canCreate" - a field
//   you may not edit is one you may not set either).
// - canUpdate: canUpdate per field, only for fields actually sent
//   (partial by design), skipping the primary key (a target, not a value
//   being written - its canUpdate is always false).
// - canDelete: a coarse canDelete check - no per-field "canDelete" either.
// Another chunk the query also touches is its "alsoRequires" (see
// QueryRequirement), checked by route.ts against that chunk's own record.
export function applyInputTypeGuard(
  chunkId: string,
  requestName: string,
  inputType: Record<string, FieldDefinition> | undefined,
  raw: Record<string, unknown>,
  userId: string,
  isOwner: boolean,
  metadata: ResourceTableMetadata | undefined,
  // Fetched live by route.ts (live-permission.ts's own
  // fetchPermissionRecord) before this is ever called - this function
  // itself does no DB/IO of its own, same as before, just reads whatever
  // record the caller already resolved instead of looking one up in a
  // static table.
  record: PermissionRecord | undefined,
  requiredCapabilities?: ("canCreate" | "canRead" | "canUpdate" | "canDelete" | "none")[]
): Record<string, unknown> {
  // An owner is immune to there being no PermissionRecord at all - a
  // normal user with none still gets the chunk hidden outright (fail
  // closed), same as before this precedence rule existed.
  if (!record && !isOwner) {
    throw new Error(`permission guard: no permission record for user "${userId}" on chunk "${chunkId}"`)
  }

  // "metadata.columns" (not "record.fields") is now the authoritative
  // column list - the chunk is the source of truth for which columns
  // even exist, with the per-user record (and any chunk-level
  // override) only ever deciding whether each one is readable, not
  // whether it's on the list at all. Alias-qualified ("alias.column")
  // to match the exact shape "permittedFields"/SORTING_LIST/FIELD
  // already need (see stripFieldAlias's own comment).
  const readableFields = new Set(
    (metadata?.columns ?? [])
      .filter((column) => resolveFieldCapability(column.column, "canRead", metadata, record, isOwner))
      .map((column) => `${metadata!.alias}.${column.column}`)
  )
  const systemContext: Record<string, unknown> = {}
  const entries = Object.entries(inputType ?? {})

  // An EXPLICITLY empty array (not "undefined" - see capabilitiesFor's
  // own comment) means something different from "no capability needed":
  // it reads as "nothing was ever configured to allow this," not "this
  // needs nothing to run" - so it blocks outright, for everyone,
  // including the owner, rather than falling through to the normal
  // by-name fallback (which would otherwise treat it exactly like
  // declaring "none" and let it run unchecked). Declaring "none" is the
  // only way to say "intentionally open" - an empty array is read as a
  // mistake or a placeholder, not a decision.
  if (requiredCapabilities !== undefined && requiredCapabilities.length === 0) {
    throw new Error(
      `permission guard: requestName "${requestName}" on chunk "${chunkId}" declares an empty requiredCapabilities - nothing has been granted to run it`
    )
  }

  // Generic, name-agnostic gate - a query that needs canCreate, canDelete,
  // and/or any other named capability says so itself (requiredCapabilities),
  // falling back to the old by-name defaults when it doesn't
  // (capabilitiesFor's own comment). A query needing more than one (e.g.
  // a hand-authored maintenance query that deletes stale rows and creates
  // missing ones in one pipeline) just declares all of them - this guard
  // never has to recognize that query's own requestName to know what it
  // needs, and a capability beyond canCreate/canDelete (e.g. "sync")
  // resolves against its own independent override instead of either of
  // those (resolveNamedCapability's own comment).
  const capabilities = capabilitiesFor(requestName, requiredCapabilities)
  for (const capability of capabilities) {
    const allowed = resolveNamedCapability(capability, metadata, record, isOwner)
    if (!allowed) {
      throw new Error(`permission guard: user "${userId}" lacks "${capability}" for requestName "${requestName}" on chunk "${chunkId}"`)
    }
  }

  // Per-field write check, for any query that writes - decided by what it
  // declares (canUpdate/canCreate), not by its requestName, so a hand-
  // authored "update-with-class" is checked exactly like "update". Every
  // value the client actually sends for one of THIS chunk's columns (top-
  // level, or inside any ROW_LIST row) needs canUpdate on that column - on
  // create too: a field you may not edit is a field you may not set. Only
  // values actually sent count (partial update / blank Excel cells are
  // fine). Skipped: the primary key (a target, never a written value - its
  // canUpdate is always false), server-set fields (actionBeforeSetValue),
  // and keys that aren't this chunk's columns (another table's - covered
  // by the query's own alsoRequires, checked by route.ts). On a create, an
  // empty string counts as "left blank", not set - a single "create" must
  // send every column (its INSERT lists them all), so the create dialog
  // sends "" for each one left empty. On an update, "" clears the field,
  // so it's checked like any other value.
  const isUpdate = requestName === "update" || capabilities.includes("canUpdate")
  if (isUpdate || capabilities.includes("canCreate")) {
    const writableColumns = new Map((metadata?.columns ?? []).map((column) => [column.column, column]))
    const assertWritable = (key: string, definition: FieldDefinition, value: unknown) => {
      const column = writableColumns.get(key)
      if (
        typeof value === "undefined" ||
        (!isUpdate && value === "") ||
        !column ||
        column.keyType === "primary" ||
        definition.actionBeforeSetValue
      ) {
        return
      }
      if (!resolveFieldCapability(key, "canUpdate", metadata, record, isOwner)) {
        throw new Error(`permission guard: user "${userId}" cannot set field "${key}" on chunk "${chunkId}"`)
      }
    }
    for (const [key, definition] of entries) {
      if (definition.source !== "client") {
        continue
      }
      if (definition.type === "TEXT") {
        assertWritable(key, definition, raw[key])
      } else if (definition.type === "ROW_LIST" && Array.isArray(raw[key])) {
        for (const [itemKey, itemDefinition] of Object.entries(definition.itemFields ?? {})) {
          const sent = (raw[key] as unknown[]).find((row) => {
            const value = typeof row === "object" && row !== null ? (row as Record<string, unknown>)[itemKey] : undefined
            return typeof value !== "undefined" && (isUpdate || value !== "")
          })
          assertWritable(itemKey, itemDefinition, sent === undefined ? undefined : (sent as Record<string, unknown>)[itemKey])
        }
      }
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

    // Pre-seeded so the switch below can simply overwrite it with a
    // real client/system value when one resolves - previously declared
    // but never actually read (the DSL path got its own defaults from
    // the pipeline's own "VARIABLES(_limit = 10)" instead, a mechanism
    // raw-sql-compiler.ts has no equivalent of), so this was dead data
    // until now.
    if (typeof definition.default !== "undefined") {
      systemContext[systemContextKey] = definition.default
    }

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
        const resolved = resolveTextField(definition, raw[key])
        if (resolved.missingRequired) {
          throw new Error(`permission guard: "${requestName}" requires "${key}"`)
        }
        if (typeof resolved.value !== "undefined") {
          systemContext[systemContextKey] = resolved.value
        }
        continue
      }
      case "ROW_LIST": {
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
        const maxItems = effectiveMaxItems(definition)
        if (requested.length > maxItems) {
          throw new Error(`permission guard: "${key}" has ${requested.length} rows, max is ${maxItems}`)
        }
        const itemEntries = Object.entries(definition.itemFields ?? {})
        if (itemEntries.length === 0) {
          throw new Error(`permission guard: "${key}" is a ROW_LIST with no "itemFields"`)
        }

        // Only the keys listed in "itemFields" are ever copied into a
        // cleaned row - anything else a row sends is dropped, so a row
        // can't write a column the query never declared.
        const rowErrors: RowError[] = []
        const cleanedRows = requested.map((row, rowIndex) => {
          const cleaned: Record<string, string> = {}
          if (typeof row !== "object" || row === null || Array.isArray(row)) {
            rowErrors.push({ row: rowIndex, field: "*", error: "row must be an object" })
            return cleaned
          }
          for (const [itemKey, itemDefinition] of itemEntries) {
            if (itemDefinition.type !== "TEXT") {
              throw new Error(`permission guard: "${key}.${itemKey}" - ROW_LIST itemFields only support "TEXT"`)
            }
            const resolved = resolveTextField(itemDefinition, (row as Record<string, unknown>)[itemKey])
            if (resolved.missingRequired) {
              rowErrors.push({ row: rowIndex, field: itemKey, error: "required" })
              continue
            }
            if (typeof resolved.value !== "undefined") {
              cleaned[systemContextKeyFor(itemDefinition)] = resolved.value
            }
          }
          return cleaned
        })
        if (rowErrors.length > 0) {
          throw new RowListValidationError(key, rowErrors)
        }
        systemContext[systemContextKey] = cleanedRows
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
// column refs - see FieldPermission's own comment above). CREATE/UPDATE's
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

// Same "fail closed" rule as applyInputTypeGuard (an owner immune to
// there being no PermissionRecord at all, a normal user without one
// still gets nothing) and the same chunk-is-authoritative column list
// (metadata.columns, not record.fields) - a frontend building a
// create/update form sees the full real column set either way, never
// just whatever a possibly-incomplete record happened to list.
// "userId"/"isOwner" are the caller's own validated session identity
// (route.ts), never client-supplied.
export function getPermissionSummary(
  chunkId: string,
  userId: string,
  isOwner: boolean,
  metadata: ResourceTableMetadata | undefined,
  // Fetched live by route.ts before this is called - see
  // applyInputTypeGuard's own comment on "record".
  record: PermissionRecord | undefined
): PermissionSummary {
  if (!record && !isOwner) {
    throw new Error(`permission guard: no permission record for user "${userId}" on chunk "${chunkId}"`)
  }
  return {
    canCreate: resolveCapability(metadata?.canCreate ?? null, record?.canCreate, isOwner, Boolean(record)),
    canDelete: resolveCapability(metadata?.canDelete ?? null, record?.canDelete, isOwner, Boolean(record)),
    fields: (metadata?.columns ?? []).map((column) => ({
      field: column.column,
      canRead: resolveFieldCapability(column.column, "canRead", metadata, record, isOwner),
      canUpdate: resolveFieldCapability(column.column, "canUpdate", metadata, record, isOwner),
    })),
  }
}
