import type { Pool } from "pg"
import { getRedisIfReady } from "../cache/redis-client"
import { deserializeSchema, serializeSchema } from "./types"
import type { ColumnSchema, DatabaseSchema, RelationSchema, TableSchema } from "./types"

const REDIS_KEY = "podlet:schema"
// Redis is a warm-start shortcut, not the source of truth - Postgres's own
// catalog always is. This just bounds how stale a cache hit can be if the
// canvas re-syncs the table shape without anything telling this pod to
// reload.
const REDIS_TTL_SECONDS = 60 * 60

// Postgres prints an identifier's ::regclass::text form pre-quoted whenever
// the name needs it (mixed case, etc.) - e.g. `"UserOtp"` as a literal
// string, quotes included. Strip them so callers get the plain table name.
function unquote(identifier: string): string {
  return identifier.replace(/^"|"$/g, "")
}

/**
 * Introspects the connected Postgres database directly - table names,
 * columns, and relations - rather than asking orchestration's API for its
 * design. Whatever orchestration's canvas has actually applied to this
 * database (via its own client-db sync) IS the schema; there's no separate
 * source of truth to fall out of sync with. Loaded once per pod and cached
 * in memory (see the singleton in ./index.ts) - a pod only ever serves one
 * database for its whole lifetime, so there's nothing to invalidate this
 * against except an explicit reload.
 */
export class SchemaCache {
  private schema: DatabaseSchema | null = null

  constructor(private readonly pool: Pool) {}

  async load(): Promise<DatabaseSchema> {
    const cached = await this.loadFromRedis()
    if (cached) {
      this.schema = cached
      return this.schema
    }

    const [columns, primaryKeys, uniques, relations] = await Promise.all([
      this.loadColumns(),
      this.loadPrimaryKeys(),
      this.loadUniques(),
      this.loadRelations(),
    ])

    const tables = new Map<string, TableSchema>()
    for (const row of columns) {
      const table = tables.get(row.table_name) ?? { name: row.table_name, columns: [] }
      const column: ColumnSchema = {
        name: row.column_name,
        dataType: row.data_type,
        isNullable: row.is_nullable === "YES",
        isPrimaryKey: primaryKeys.has(`${row.table_name}.${row.column_name}`),
        isUnique: uniques.has(`${row.table_name}.${row.column_name}`),
      }
      table.columns.push(column)
      tables.set(row.table_name, table)
    }

    this.schema = { tables, relations }
    await this.saveToRedis(this.schema)
    return this.schema
  }

  // Best-effort read - a down/unconfigured Redis pod just means "no hit",
  // never an error. A corrupt cached value is treated the same way: fall
  // through to a real introspection rather than throwing.
  private async loadFromRedis(): Promise<DatabaseSchema | null> {
    const redis = getRedisIfReady()
    if (!redis) return null
    try {
      const raw = await redis.get(REDIS_KEY)
      if (!raw) return null
      return deserializeSchema(JSON.parse(raw))
    } catch {
      return null
    }
  }

  // Best-effort write - the in-memory this.schema is already the real
  // result by the time this is called, so a failure here just means the
  // next pod restart re-introspects instead of getting a warm start.
  private async saveToRedis(schema: DatabaseSchema): Promise<void> {
    const redis = getRedisIfReady()
    if (!redis) return
    try {
      await redis.set(REDIS_KEY, JSON.stringify(serializeSchema(schema)), "EX", REDIS_TTL_SECONDS)
    } catch {
      // ignored - see comment above
    }
  }

  getSchema(): DatabaseSchema {
    if (!this.schema) {
      throw new Error("Schema not loaded yet - call load() first.")
    }
    return this.schema
  }

  getTable(tableName: string): TableSchema | undefined {
    return this.getSchema().tables.get(tableName)
  }

  private async loadColumns() {
    const result = await this.pool.query<{
      table_name: string
      column_name: string
      data_type: string
      is_nullable: string
    }>(
      `SELECT table_name, column_name, data_type, is_nullable
       FROM information_schema.columns
       WHERE table_schema = 'public'
       ORDER BY table_name, ordinal_position`
    )
    return result.rows
  }

  private async loadPrimaryKeys(): Promise<Set<string>> {
    const result = await this.pool.query<{ table_name: string; column_name: string }>(
      `SELECT tc.table_name, kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public'`
    )
    return new Set(result.rows.map((row) => `${row.table_name}.${row.column_name}`))
  }

  private async loadUniques(): Promise<Set<string>> {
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
  private async loadRelations(): Promise<RelationSchema[]> {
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
