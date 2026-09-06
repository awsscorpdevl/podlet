import { getPool } from "../db/pool"
import { SchemaCache } from "./schema-cache"

// One cache for the whole pod's lifetime, loaded on first use - matches the
// pool itself being a per-pod singleton (see ../db/pool.ts). API routes
// call this to get the already-loaded cache without re-querying
// information_schema on every request.
let cache: SchemaCache | null = null

export async function getSchemaCache(): Promise<SchemaCache> {
  if (!cache) {
    cache = new SchemaCache(getPool())
    await cache.load()
  }
  return cache
}

export { SchemaCache } from "./schema-cache"
export type { ColumnSchema, DatabaseSchema, RelationSchema, TableSchema } from "./types"
