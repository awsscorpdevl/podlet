import type { Pool } from "pg"
import { getRedisIfReady } from "../cache/redis-client"
import { SchemaIntrospectionQuery } from "../db-query/schema-introspection-query"
import { deserializeSchema, serializeSchema } from "./types"
import type { ColumnSchema, DatabaseSchema, RelationSchema, TableSchema } from "./types"

const REDIS_KEY = "podlet:schema"
// Redis is a warm-start shortcut, not the source of truth - Postgres's own
// catalog always is. This just bounds how stale a cache hit can be if the
// canvas re-syncs the table shape without anything telling this pod to
// reload.
const REDIS_TTL_SECONDS = 60 * 60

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
  private readonly query: SchemaIntrospectionQuery

  constructor(pool: Pool) {
    this.query = new SchemaIntrospectionQuery(pool)
  }

  async load(): Promise<DatabaseSchema> {
    const cached = await this.loadFromRedis()
    if (cached) {
      this.schema = cached
      return this.schema
    }

    const [columns, primaryKeys, uniques, relations] = await Promise.all([
      this.query.loadColumns(),
      this.query.loadPrimaryKeys(),
      this.query.loadUniques(),
      this.query.loadRelations(),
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
    const redis = await getRedisIfReady()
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
    const redis = await getRedisIfReady()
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
}
