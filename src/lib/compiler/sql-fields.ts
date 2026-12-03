// The field shapes raw-sql-compiler.ts substitutes into a query's
// {{placeholders}}, and the error a bad bulk upload throws.
//
// "type" says how a value goes into the SQL: FIELD_LIST / CONDITION /
// SORTING_LIST / FIELD are trusted SQL text built by podlet (column lists,
// a parsed filter, ORDER BY entries); everything else is a bound parameter.

export type FieldSource = "client" | "system"

export type FieldType = "FIELD_LIST" | "CONDITION" | "SORTING" | "SORTING_LIST" | "PAGE" | "INTEGER" | "TEXT" | "TEXT_LIST" | "FIELD" | "ROW_LIST"

export interface FieldDefinition {
  type: FieldType
  variable: string
  source: FieldSource
  default?: string | number
  required?: boolean
  itemFields?: Record<string, FieldDefinition>
  maxItems?: number
}

export interface RowError {
  row: number
  field: string
  error: string
}

// Thrown when a ROW_LIST has bad rows - carries every problem found, not
// just the first, so an upload preview can highlight each one.
export class RowListValidationError extends Error {
  constructor(
    public readonly field: string,
    public readonly rowErrors: RowError[]
  ) {
    super(`"${field}" has ${rowErrors.length} invalid row(s)`)
  }
}
