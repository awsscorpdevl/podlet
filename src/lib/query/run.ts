import type { PoolClient } from "pg"
import { getPool } from "@/lib/db/pool"
import { compileRawSql } from "@/lib/compiler/raw-sql-compiler"
import { shapeOutput } from "@/lib/compiler/output-shaper"
import type { FieldDefinition } from "@/lib/compiler/sql-fields"
import { APP_USER_SETTING, resolveUserRole, runAsGroupRole } from "@/lib/rbac/as-group-role"
import { maskUnreadableColumns } from "./mask-columns"
import { guardProtectedTables } from "./protected-tables"
import { resolveRequest } from "./request"
import { QueryRequestError, type BackendQuery, type QueryField } from "./types"

// Runs one backend query for one caller:
//   1. access   - "owner" needs the account owner, "member" any signed-in
//                 user, "public" nobody
//   2. role     - a member runs inside their group role (from their scopes);
//                 the owner and public queries run as the app's own DB user
//   3. request  - the body checked field by field (request.ts)
//   4. SQL      - every statement compiled and run in ONE transaction,
//                 inside the role: grants and row policies apply
//   5. reply    - shaped by the query's "response" (or the raw rows)

export interface Caller {
  userId: string
  isOwner: boolean
  // The role a member picked to work as (see lib/auth/session.ts).
  activeRole?: string | null
}

/** The caller a signed-in session stands for. */
export function callerOf(session: { userId: string; userAccountType: string | null; activeRole?: string | null }): Caller {
  return { userId: session.userId, isOwner: session.userAccountType === "owner", activeRole: session.activeRole ?? null }
}

export async function runQuery(query: BackendQuery, body: Record<string, unknown>, caller: Caller | null) {
  if (query.access !== "public" && !caller) {
    throw new QueryRequestError("Sign in to use this.", 401)
  }
  if (query.access === "owner" && !caller?.isOwner) {
    throw new QueryRequestError("Only the account owner can use this.", 403)
  }

  // A member's role; the owner and public queries have none (full access
  // as the app's DB user - a public query should only read public data).
  let role: string | null = null
  if (caller && !caller.isOwner && query.access !== "public") {
    const resolved = await resolveUserRole(caller.userId, mainTable(query), caller.activeRole ?? null)
    if (!resolved) {
      throw new QueryRequestError(
        "You have no role yet - the owner can give you a scope in a role on Team → Scopes.",
        403
      )
    }
    role = resolved.roleName
  }

  // Sign-in tables stay out of the app (OTPs, reset tokens, password hashes).
  guardProtectedTables(query, body)
  const values = await resolveRequest(query.request, body, role)
  const inputType = toCompilerFields(query.request)
  // As a group role, columns it may not read come back empty instead of
  // refusing the whole statement (see mask-columns.ts).
  const hiddenByTable = new Map()
  const hiddenColumns = new Set<string>()
  const execute = async (client: Pick<PoolClient, "query">) => {
    const results: unknown[][] = []
    for (const statement of query.sql) {
      const compiled = compileRawSql(statement, inputType, values)
      let sql = compiled.sql
      if (role !== null) {
        const masked = await maskUnreadableColumns(compiled.sql, role, hiddenByTable)
        sql = masked.sql
        for (const column of masked.hidden) hiddenColumns.add(column)
      }
      results.push((await client.query(sql, compiled.params)).rows)
    }
    return results
  }

  const results =
    role !== null
      ? await runAsGroupRole(role, caller!.userId, execute)
      : await inTransaction(execute, caller?.userId ?? null)
  const output = query.response ? shapeOutput(query.response, results, query.id) : results
  // Which columns came back empty because the role may not read them - the
  // table page leaves those out. Only on an object reply (e.g. { rows, total }).
  if (hiddenColumns.size > 0 && output && typeof output === "object" && !Array.isArray(output)) {
    return { ...(output as Record<string, unknown>), hiddenColumns: [...hiddenColumns] }
  }
  return output
}

/** The table a query is mostly about - picks the member's role when they have several. */
function mainTable(query: BackendQuery): string {
  return query.sourceTable ?? Object.values(query.request).find((field) => field.table)?.table ?? query.group
}

// The SQL compiler's field shape: placeholder = field name. NOW and BOOLEAN
// are plain bound values to it, like TEXT.
function toCompilerFields(fields: Record<string, QueryField>): Record<string, FieldDefinition> {
  return Object.fromEntries(
    Object.entries(fields).map(([key, field]) => [
      key,
      {
        type: field.type === "NOW" || field.type === "BOOLEAN" ? "TEXT" : field.type,
        variable: key,
        source: field.source,
        required: field.required,
      } as FieldDefinition,
    ])
  )
}

// The owner's (and public queries') transaction, as podlet's own login
// (podlet_admin). The signed-in user goes into app.user_id too, so an
// "in scope of" row rule on podlet_admin can find their scopes.
async function inTransaction<T>(fn: (client: PoolClient) => Promise<T>, userId: string | null = null): Promise<T> {
  const client = await getPool().connect()
  try {
    await client.query("BEGIN")
    if (userId !== null) {
      // true = for this transaction only.
      await client.query("SELECT set_config($1, $2, true)", [APP_USER_SETTING, userId])
    }
    const result = await fn(client)
    await client.query("COMMIT")
    return result
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {})
    throw error
  } finally {
    client.release()
  }
}
