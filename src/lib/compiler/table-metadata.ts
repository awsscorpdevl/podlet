import { CompilerV2, extractPipelineAliasTables, extractWildcardAliases, type AliasSchema, type ChunkV2 } from "@/lib/compiler/compiler"
import { getPool } from "@/lib/db/pool"

// A chunk's own JOIN/SELECT shape defines a "virtual table" - not any
// one real table's columns, but whatever that specific chunk actually
// outputs (renamed fields, joined columns, all of it). The permission
// checker needs to know that full universe - as the OWNER would see it
// (unrestricted access) - before it can decide which subset of it a
// given role is allowed to see.
//
// Rather than re-deriving that list ourselves from the AST (duplicating
// CodeGeneration's own renaming/wildcard logic), this compiles the
// chunk with a fully-permissive systemContext and asks Postgres itself
// for the resulting column names, via "LIMIT 0" - no rows come back,
// just the real row description.
//
// If two joined tables both expose a column with the same name (e.g.
// two "id" columns via "SELECT *"), Postgres's row description can't
// tell them apart either - that's not something this function silently
// resolves. It's the chunk author's job to disambiguate (an explicit
// "AS" rename), same as any other naming collision in this language;
// this just throws a clear error naming the duplicate instead of
// quietly returning ambiguous metadata.

export interface FieldMetadataEntry {
  column: string
  aliasFieldName: string
}

export async function getChunkVirtualTableMetadata(chunk: ChunkV2, ownerSystemContext: Record<string, unknown>): Promise<FieldMetadataEntry[]> {
  // A chunk can compile to more than one query now (e.g. a resource's
  // rows + its count) - this is about the "real" data-shaped one, which
  // by convention is always entry 0.
  const [{ sql, params }] = new CompilerV2().compile({ chunk, systemContext: ownerSystemContext })
  const result = await getPool().query(`SELECT * FROM (${sql}) AS "virtualTable" LIMIT 0`, params)

  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const field of result.fields) {
    if (seen.has(field.name)) {
      duplicates.add(field.name)
    }
    seen.add(field.name)
  }
  if (duplicates.size > 0) {
    throw new Error(
      `table-metadata: chunk's virtual table has ambiguous duplicate column name(s) [${[...duplicates].join(", ")}] - rename one side with "AS" in the chunk's SELECT(...) to disambiguate`
    )
  }

  return result.fields.map((field) => ({ column: field.name, aliasFieldName: field.name }))
}

// Each alias's real column list, straight from the live schema - no
// hardcoded columns per table, works for any chunk. This is what makes
// "*"/"alias.*" expand into concrete, alias-prefixed columns by
// default: pass this as compile()'s "schema" option and CodeGeneration
// does the rest (quoteOutputLabel already labels every column
// "alias.column", which is already unique per alias - no renaming
// needed).
//
// Alias -> real table name comes from compiler.ts's own
// extractPipelineAliasTables (a real parse, not a regex scan over the
// pipeline text) - this used to have its own independent regex here,
// but that silently broke the moment WITH(...)/USING(...)/LOOKUPL,R,F
// existed (e.g. it would match a CTE's own internal FROM(...) instead
// of the real outer one, since a bare regex can't tell "inside WITH's
// parens" from "the real clause").
//
// Only fetched for an alias extractWildcardAliases says is actually
// wildcard-expanded - not every alias in scope. This matters now that
// USING/LOOKUP can point at a WITH(...) CTE rather than a real table:
// a CTE has no information_schema.columns entry at all (it isn't a
// persisted relation), so querying it unconditionally would fail even
// when nothing in the query ever wildcards that alias.
export async function getChunkAliasSchema(chunk: ChunkV2): Promise<AliasSchema> {
  const aliasToTable = extractPipelineAliasTables(chunk.pipelines[0])
  const wildcardAliases = extractWildcardAliases(chunk.pipelines[0])
  const schema: AliasSchema = {}
  for (const [alias, table] of aliasToTable) {
    if (!wildcardAliases.has(alias)) continue
    schema[alias] = await getTableColumns(table)
  }
  return schema
}

async function getTableColumns(tableName: string): Promise<string[]> {
  return (await getTableColumnDetails(tableName)).map((entry) => entry.column)
}

export interface ColumnDetail {
  column: string
  dataType: string
}

async function getTableColumnDetails(tableName: string): Promise<ColumnDetail[]> {
  const result = await getPool().query(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`,
    [tableName]
  )
  if (result.rowCount === 0) {
    throw new Error(`table-metadata: table "${tableName}" has no columns (does it exist?)`)
  }
  return result.rows.map((row) => ({ column: row.column_name as string, dataType: row.data_type as string }))
}

// A COLUMNS(...) chunk compiles to one query per alias, in FROM/LOOKUP
// declaration order (see CodeGenerationV2.generateColumns) - this gives
// the caller that same alias order back, so it can zip it with the
// resulting array of row-sets to know which result belongs to which
// alias.
export function getChunkAliasOrder(chunk: ChunkV2): string[] {
  return [...extractPipelineAliasTables(chunk.pipelines[0]).keys()]
}
