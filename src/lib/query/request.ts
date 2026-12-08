import { RowListValidationError, type RowError } from "@/lib/compiler/sql-fields"
import { readableColumns } from "./columns"
import { QueryRequestError, type QueryField } from "./types"

// Turns a request body into the values the query's {{placeholders}} get,
// field by field from the query's own "request". Only shape is checked
// here - what the caller may read or write is decided by the database
// itself (the query runs inside their group role). A field that's not
// required and not sent gets no value, so its SET entry / AND term is
// dropped from the SQL.
//
// The column fields (FIELD_LIST, FIELD, SORTING_LIST) use the columns the
// caller may read, so a request never names a column the role can't see.

const DEFAULT_MAX_ROWS = 500
const HARD_MAX_ROWS = 5000

type ColumnLookup = (table: string) => Promise<string[]>

/**
 * role: the group role the request runs as, or null for the owner (every
 * column readable). Returns the placeholder values, keyed by field name.
 */
export async function resolveRequest(
  fields: Record<string, QueryField>,
  body: Record<string, unknown>,
  role: string | null
): Promise<Record<string, unknown>> {
  // One readable-columns lookup per table, however many fields use it.
  const cache = new Map<string, Promise<string[]>>()
  const columnsOf: ColumnLookup = (table) => {
    let pending = cache.get(table)
    if (!pending) {
      pending = readableColumns(table, role)
      cache.set(table, pending)
    }
    return pending
  }

  const values: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(fields)) {
    const value = await resolveField(key, field, body[key], columnsOf)
    if (value !== undefined) values[key] = value
  }
  return values
}

async function resolveField(
  key: string,
  field: QueryField,
  raw: unknown,
  columnsOf: ColumnLookup
): Promise<unknown> {
  // Filled by podlet, never taken from the request.
  if (field.type === "NOW") return new Date().toISOString()
  if (field.type === "FIELD_LIST") {
    const { table, alias, readable } = await columnsFor(key, field, columnsOf)
    if (readable.length === 0) {
      throw new QueryRequestError(`You may not read any column of ${table}.`, 403)
    }
    return readable.map((column) => `${alias}.${column}`).join(",")
  }

  // A text field left blank counts as not sent when it has a default (a
  // column default - e.g. the create form's empty input): the default wins.
  const blankWithDefault = field.type === "TEXT" && field.default !== undefined && raw === ""
  const missing = raw === undefined || raw === null || blankWithDefault
  if (missing) {
    if (field.default !== undefined) return defaultFor(key, field, columnsOf)
    if (field.required) throw new QueryRequestError(`"${key}" is required.`)
    return undefined
  }

  switch (field.type) {
    case "TEXT": {
      if (typeof raw !== "string" && typeof raw !== "number" && typeof raw !== "boolean") {
        throw new QueryRequestError(`"${key}" must be text.`)
      }
      const text = String(raw)
      const problem = patternProblem(key, field, text)
      if (problem) throw new QueryRequestError(problem)
      return text
    }

    case "INTEGER": {
      const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw
      if (typeof n !== "number" || !Number.isInteger(n) || n < 0) {
        throw new QueryRequestError(`"${key}" must be a whole number, 0 or more.`)
      }
      return field.max !== undefined ? Math.min(n, field.max) : n
    }

    case "BOOLEAN":
      if (typeof raw === "boolean") return raw
      if (raw === "true" || raw === "false") return raw === "true"
      throw new QueryRequestError(`"${key}" must be true or false.`)

    case "TEXT_LIST": {
      const list = Array.isArray(raw) ? raw : [raw]
      if (!list.every((item) => typeof item === "string" || typeof item === "number")) {
        throw new QueryRequestError(`"${key}" must be a list of text values.`)
      }
      if (list.length === 0) {
        if (field.required) throw new QueryRequestError(`"${key}" needs at least one value.`)
        return undefined
      }
      return list.map(String)
    }

    case "CONDITION":
      // Written in the filter syntax client-conditions.ts builds; the SQL
      // compiler parses it and binds every value as a parameter.
      if (typeof raw !== "string") throw new QueryRequestError(`"${key}" must be a filter condition.`)
      return raw.trim() === "" ? undefined : raw

    case "FIELD": {
      const { table, alias, readable } = await columnsFor(key, field, columnsOf)
      const column = bareColumn(raw, alias)
      if (!column || !readable.includes(column)) {
        throw new QueryRequestError(`"${key}": ${String(raw)} isn't a column of ${table} you may read.`, 403)
      }
      return `${alias}.${column}`
    }

    case "SORTING_LIST": {
      const { alias, readable } = await columnsFor(key, field, columnsOf)
      const entries = (Array.isArray(raw) ? raw : String(raw).split(","))
        .map((entry) => parseSort(entry, alias))
        .filter((entry): entry is { column: string; direction: string } => entry !== null)
      // A column the caller can't read is skipped (sorting by it would leak
      // its order); nothing usable left -> the default order.
      const allowed = entries.filter((entry) => readable.includes(entry.column))
      if (allowed.length === 0) return field.default !== undefined ? defaultFor(key, field, columnsOf) : undefined
      return allowed.map((entry) => `${alias}.${entry.column}:${entry.direction}`).join(",")
    }

    case "ROW_LIST":
      return resolveRows(key, field, raw)

    default:
      throw new QueryRequestError(`"${key}" has an unknown type.`)
  }
}

// A default value, through the same checks as a sent one (so a SORTING_LIST
// default on a column the caller can't read is dropped, not used).
async function defaultFor(key: string, field: QueryField, columnsOf: ColumnLookup) {
  if (field.type === "SORTING_LIST") {
    const { alias, readable } = await columnsFor(key, field, columnsOf)
    const entries = String(field.default)
      .split(",")
      .map((entry) => parseSort(entry, alias))
      .filter((entry): entry is { column: string; direction: string } => entry !== null && readable.includes(entry.column))
    return entries.length ? entries.map((e) => `${alias}.${e.column}:${e.direction}`).join(",") : undefined
  }
  return field.default
}

// The columns a column field may name, under its alias: a real table's
// columns the caller may read, or - for a joined result - its listed
// "columns" (the database still checks those, the query runs in the role).
async function columnsFor(key: string, field: QueryField, columnsOf: ColumnLookup) {
  if (!field.alias || (!field.table && !field.columns?.length)) {
    throw new Error(`query field "${key}" (${field.type}) has no table/columns or alias`)
  }
  const readable = field.columns?.length ? field.columns : await columnsOf(field.table!)
  return { table: field.table ?? "this result", alias: field.alias, readable }
}

// "S.studentName" or "studentName" -> "studentName" (the alias, if given,
// must be this field's own).
function bareColumn(raw: unknown, alias: string): string | null {
  if (typeof raw !== "string") return null
  const [first, second] = raw.split(".")
  if (second === undefined) return first || null
  return first === alias && second ? second : null
}

// { field, direction } or "S.id:desc" -> { column, direction }; anything else -> null.
function parseSort(entry: unknown, alias: string): { column: string; direction: string } | null {
  let field: unknown
  let direction: unknown
  if (typeof entry === "string") {
    ;[field, direction] = entry.split(":").map((part) => part.trim())
  } else if (entry && typeof entry === "object") {
    ;({ field, direction } = entry as { field?: unknown; direction?: unknown })
  }
  const column = bareColumn(field, alias)
  const dir = String(direction ?? "asc").toLowerCase()
  return column && (dir === "asc" || dir === "desc") ? { column, direction: dir } : null
}

// A TEXT field's "pattern": the whole value must match it (anchored, so
// "\d{10}" means exactly 10 digits). Returns what's wrong, or null.
function patternProblem(key: string, field: QueryField, value: string): string | null {
  if (!field.pattern || value === "") return null
  let regex: RegExp
  try {
    regex = new RegExp(`^(?:${field.pattern})$`)
  } catch {
    return `"${key}" has an invalid pattern in its query - ask the admin to fix it.`
  }
  return regex.test(value) ? null : (field.patternMessage ?? `"${key}" isn't in the expected format.`)
}

// Many rows (bulk create): each row keeps only the listed fields, every
// problem in every row is collected, and the rows are capped.
function resolveRows(key: string, field: QueryField, raw: unknown) {
  if (!Array.isArray(raw) || raw.length === 0) {
    if (field.required) throw new QueryRequestError(`"${key}" needs at least one row.`)
    return undefined
  }
  const maxItems = Math.min(field.maxItems ?? DEFAULT_MAX_ROWS, HARD_MAX_ROWS)
  if (raw.length > maxItems) {
    throw new QueryRequestError(`"${key}" has ${raw.length} rows; at most ${maxItems} at a time.`)
  }
  const itemFields = Object.entries(field.itemFields ?? {})
  const rowErrors: RowError[] = []
  const rows = raw.map((row, index) => {
    const cleaned: Record<string, string> = {}
    if (typeof row !== "object" || row === null || Array.isArray(row)) {
      rowErrors.push({ row: index, field: "*", error: "row must be an object" })
      return cleaned
    }
    for (const [itemKey, itemField] of itemFields) {
      if (itemField.type === "NOW") {
        cleaned[itemKey] = new Date().toISOString()
        continue
      }
      const value = (row as Record<string, unknown>)[itemKey]
      if (value === undefined || value === null || value === "") {
        // A blank cell gets the column's default, if it has one.
        if (itemField.default !== undefined) {
          cleaned[itemKey] = String(itemField.default)
          continue
        }
        if (itemField.required) rowErrors.push({ row: index, field: itemKey, error: "required" })
        continue
      }
      const text = String(value)
      const problem = patternProblem(itemKey, itemField, text)
      if (problem) {
        rowErrors.push({ row: index, field: itemKey, error: problem })
        continue
      }
      cleaned[itemKey] = text
    }
    return cleaned
  })
  if (rowErrors.length > 0) throw new RowListValidationError(key, rowErrors)
  return rows
}
