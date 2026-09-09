import type { Pool } from "pg"

// Postgres prints an identifier's ::regclass::text form pre-quoted whenever
// the name needs it (mixed case, etc.) - e.g. `"UserOtp"` as a literal
// string, quotes included. Strip them so callers get the plain table name.
function unquote(identifier: string): string {
  return identifier.replace(/^"|"$/g, "")
}

export interface ColumnRow {
  table_name: string
  column_name: string
  data_type: string
  is_nullable: string
}

export interface RelationRow {
  tableName: string
  columnName: string
  referencesTable: string
  referencesColumn: string
}

// Raw catalog queries for discovering an arbitrary database's own shape.
// Unlike UserQuery, there's no fixed column structure to hold as a source
// of truth here - discovering that structure is the whole point, so this
// just wraps the pool and the query methods, one per catalog question.
export class SchemaIntrospectionQuery {
  constructor(private readonly pool: Pool) {}

  async loadColumns(): Promise<ColumnRow[]> {
    const result = await this.pool.query<ColumnRow>(
      `SELECT table_name, column_name, data_type, is_nullable
       FROM information_schema.columns
       WHERE table_schema = 'public'
       ORDER BY table_name, ordinal_position`
    )
    return result.rows
  }

  async loadPrimaryKeys(): Promise<Set<string>> {
    const result = await this.pool.query<{ table_name: string; column_name: string }>(
      `SELECT tc.table_name, kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public'`
    )
    return new Set(result.rows.map((row) => `${row.table_name}.${row.column_name}`))
  }

  async loadUniques(): Promise<Set<string>> {
    const result = await this.pool.query<{ table_name: string; column_name: string }>(
      `SELECT tc.table_name, kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       WHERE tc.constraint_type = 'UNIQUE' AND tc.table_schema = 'public'`
    )
    return new Set(result.rows.map((row) => `${row.table_name}.${row.column_name}`))
  }

  // Same pg_constraint approach as orchestration-backend's
  // ClientTableSyncService.getPhysicalDependents, just without a WHERE
  // scoping it to one table - this wants every relation in the database at
  // once. Single-column foreign keys only, matching what orchestration's
  // canvas can actually produce.
  async loadRelations(): Promise<RelationRow[]> {
    const result = await this.pool.query<{
      table_name: string
      column_name: string
      references_table: string
      references_column: string
    }>(
      `SELECT
         conrelid::regclass::text AS table_name,
         a.attname AS column_name,
         confrelid::regclass::text AS references_table,
         af.attname AS references_column
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       JOIN pg_attribute af ON af.attrelid = c.confrelid AND af.attnum = c.confkey[1]
       WHERE c.contype = 'f'`
    )
    return result.rows.map((row) => ({
      tableName: unquote(row.table_name),
      columnName: row.column_name,
      referencesTable: unquote(row.references_table),
      referencesColumn: row.references_column,
    }))
  }
}
