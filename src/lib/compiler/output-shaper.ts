// Turns a query's raw result sets (one array of rows per "rawPipeline"
// entry, in order) into the response shape its own "outputType" declares -
// so a frontend gets e.g. { rows, total } instead of re-deriving that from
// [[...rows], [{ count: "42" }]] itself. Pure, no DB/IO, same as
// lib/query/request.ts; it only ever reshapes what the SQL already returned
// (never adds data), so it can't widen what a user is allowed to see.

export type OutputFieldType = "ROW_LIST" | "ROW" | "VALUE" | "VALUE_LIST"
export type OutputCast = "INTEGER" | "NUMBER" | "BOOLEAN" | "TEXT"

// Mirrors orchestration-backend's own BackendChunkOutputFieldDto.
export interface OutputField {
  type: OutputFieldType
  // Which rawPipeline entry's rows to read.
  from: number
  // VALUE/VALUE_LIST: a bare column name ("count", "id"), or "$first" for a
  // row's only column (e.g. a SELECT DISTINCT of one field).
  column?: string
  cast?: OutputCast
  // Used when there's no row to read from.
  default?: string | number | boolean | null
}

type Row = Record<string, unknown>

// "S.name" -> "name". A bare name two of the row's keys would share (a
// join: "S.id" and "AC.id") keeps its full "alias.column" form instead, so
// nothing is silently overwritten. Keys without a "." stay as they are.
export function stripAliases(row: Row): Row {
  const bareCounts = new Map<string, number>()
  for (const key of Object.keys(row)) {
    const bare = bareName(key)
    bareCounts.set(bare, (bareCounts.get(bare) ?? 0) + 1)
  }
  const result: Row = {}
  for (const [key, value] of Object.entries(row)) {
    const bare = bareName(key)
    result[(bareCounts.get(bare) ?? 0) > 1 ? key : bare] = value
  }
  return result
}

function bareName(key: string): string {
  const dot = key.lastIndexOf(".")
  return dot === -1 ? key : key.slice(dot + 1)
}

// A row's value for a bare column name - matched against either an exact
// key ("count") or an aliased one ("S.id" for "id"); "$first" is whatever
// the row's first (normally only) column is.
function readColumn(row: Row, column: string): unknown {
  if (column === "$first") {
    return Object.values(row)[0]
  }
  if (column in row) {
    return row[column]
  }
  const key = Object.keys(row).find((candidate) => bareName(candidate) === column)
  return key === undefined ? undefined : row[key]
}

// null/undefined stay null - an empty value is never turned into 0/""/false.
function castValue(value: unknown, cast: OutputCast | undefined): unknown {
  if (value === null || value === undefined) {
    return null
  }
  switch (cast) {
    case "INTEGER": {
      const parsed = Number.parseInt(String(value), 10)
      return Number.isNaN(parsed) ? null : parsed
    }
    case "NUMBER": {
      const parsed = Number(value)
      return Number.isNaN(parsed) ? null : parsed
    }
    case "BOOLEAN":
      return typeof value === "boolean" ? value : ["true", "t", "1", "yes"].includes(String(value).toLowerCase())
    case "TEXT":
      return value instanceof Date ? value.toISOString() : String(value)
    default:
      return value
  }
}

// "queryLabel" (e.g. "students/get") only names the query in an error.
export function shapeOutput(
  outputType: Record<string, OutputField>,
  results: unknown[][],
  queryLabel: string
): Record<string, unknown> {
  const shaped: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(outputType)) {
    const rows = results[field.from] as Row[] | undefined
    if (!rows) {
      throw new Error(
        `output shaper: "${queryLabel}" outputType.${key} reads result ${field.from}, but the query only has ${results.length}`
      )
    }
    const fallback = field.default === undefined ? null : field.default
    switch (field.type) {
      case "ROW_LIST":
        shaped[key] = rows.map(stripAliases)
        break
      case "ROW":
        shaped[key] = rows[0] ? stripAliases(rows[0]) : null
        break
      case "VALUE": {
        const value = rows[0] ? castValue(readColumn(rows[0], field.column ?? ""), field.cast) : null
        shaped[key] = value ?? fallback
        break
      }
      case "VALUE_LIST":
        shaped[key] = rows.map((row) => castValue(readColumn(row, field.column ?? ""), field.cast))
        break
      default: {
        const unhandled: never = field.type
        throw new Error(`output shaper: unknown output type "${unhandled}"`)
      }
    }
  }
  return shaped
}
