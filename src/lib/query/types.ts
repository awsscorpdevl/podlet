import type { OutputField } from "@/lib/compiler/output-shaper"

// One backend query, as orchestration stores it (its backend_queries table)
// - mirrors orchestration-backend's backend-query.types.ts. podlet runs it
// at POST /api/q/<id>.

export type QueryAccess = "owner" | "member" | "public"

export type QueryFieldType =
  | "TEXT"
  | "INTEGER"
  | "BOOLEAN"
  | "TEXT_LIST"
  | "ROW_LIST"
  | "FIELD_LIST"
  | "FIELD"
  | "SORTING_LIST"
  | "CONDITION"
  | "NOW"

export interface QueryField {
  type: QueryFieldType
  source: "client" | "system"
  required?: boolean
  default?: string | number | boolean
  /** INTEGER: the largest value accepted (bigger ones are capped). */
  max?: number
  /**
   * TEXT: the whole value must match this regular expression (e.g. "\d{10}"
   * for a 10-digit mobile number) - checked whenever a value is sent, not
   * when it's left out. patternMessage is what the user is told otherwise.
   */
  pattern?: string
  patternMessage?: string
  /** FIELD_LIST / FIELD / SORTING_LIST: the table, and its alias in the SQL. */
  table?: string
  alias?: string
  /**
   * Instead of a table, for a joined result ("(SELECT ... JOIN ...) AS D"):
   * its columns. Used as given - the query runs inside the caller's role, so
   * the database itself refuses any column they may not read.
   */
  columns?: string[]
  /** ROW_LIST: one row's fields (TEXT or NOW), and the row cap. */
  itemFields?: Record<string, QueryField>
  maxItems?: number
}

export interface BackendQuery {
  id: string
  group: string
  description: string | null
  access: QueryAccess
  /** One statement per entry, run in order in one transaction. */
  sql: string[]
  /** Request fields; each key is its {{placeholder}} in the SQL. */
  request: Record<string, QueryField>
  /** How the results become the reply; null = the raw rows. */
  response: Record<string, OutputField> | null
  source: "generated" | "custom"
  sourceTable: string | null
  customized: boolean
}

/** A request podlet can't run as sent: 400, or 403 / 404 / 409 from the checks. */
export class QueryRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number = 400
  ) {
    super(message)
  }
}
