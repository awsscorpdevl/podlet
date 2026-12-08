import type { BackendQuery } from "./types"
import { QueryRequestError } from "./types"

// Tables podlet's own sign-in uses, kept out of the app's screens and
// queries (table pages, /api/q, /api/tables). The database still lets
// podlet's login (podlet_admin) do everything - podlet's sign-in, sign-up,
// email-code and forgot-password code reads and writes these directly
// (src/lib/db-query/*), not through backend queries, so it keeps working.
//
//   blocked   - the table doesn't exist as far as the app is concerned
//   hidden    - never returned, and can't be filtered / sorted / searched on
//   readOnly  - shown, but not changed from the app (sign-in flows own them)
//   noCreate  - rows aren't added from the app (sign-up adds users)
interface Protection {
  blocked?: boolean
  hidden?: string[]
  readOnly?: string[]
  noCreate?: boolean
}

const PROTECTED: Record<string, Protection> = {
  // Email codes and password-reset tokens (hashed) - nothing for a screen.
  UserOtp: { blocked: true },
  UserResetToken: { blocked: true },
  User: {
    hidden: [
      "passwordHash",
      "passwordChangedAt",
      "failedLoginAttempts",
      "lockUntil",
      "uid",
      "fileId",
      "fileObjectKey",
    ],
    // Changing these would skip email verification or change who's owner.
    readOnly: ["id", "email", "userAccountType", "isEmailVerified", "isPhoneVerified", "lastLoginAt", "createdAt", "updatedAt"],
    noCreate: true,
  },
}

export function isBlockedTable(table: string): boolean {
  return Boolean(PROTECTED[table]?.blocked)
}

/** Columns of `table` the app never returns or lets anyone filter / sort on. */
export function hiddenColumns(table: string): string[] {
  return PROTECTED[table]?.hidden ?? []
}

/** Columns the app shows but never changes. */
export function readOnlyColumns(table: string): string[] {
  return [...(PROTECTED[table]?.readOnly ?? []), ...hiddenColumns(table)]
}

export function createAllowed(table: string): boolean {
  return !PROTECTED[table]?.noCreate && !isBlockedTable(table)
}

// The tables a query touches: its own table, its column fields' tables, and
// any protected table named (quoted) in its SQL.
function tablesOf(query: BackendQuery): Set<string> {
  const tables = new Set<string>()
  if (query.sourceTable) tables.add(query.sourceTable)
  for (const field of Object.values(query.request)) if (field.table) tables.add(field.table)
  const sql = query.sql.join("\n")
  for (const name of Object.keys(PROTECTED)) if (sql.includes(`"${name}"`)) tables.add(name)
  return tables
}

/**
 * Refuses, before anything runs, a query on a blocked table, adding rows to
 * a no-create table, or a request that sets a hidden / read-only column.
 */
export function guardProtectedTables(query: BackendQuery, body: Record<string, unknown>) {
  const tables = tablesOf(query)
  for (const table of tables) {
    if (isBlockedTable(table)) {
      throw new QueryRequestError(`${table} isn't available in the app.`, 403)
    }
  }
  // A filter on a hidden column would leak it (e.g. guessing a password
  // hash), so a condition may not name one. Quoted values are ignored - only
  // a column reference counts.
  const hidden = [...tables].flatMap((table) => hiddenColumns(table))
  if (hidden.length > 0) {
    for (const [key, field] of Object.entries(query.request)) {
      const raw = body[key]
      if (field.type !== "CONDITION" || typeof raw !== "string") continue
      const outsideQuotes = raw.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, " ")
      const named = hidden.filter((column) => new RegExp(`(^|[^\\w])(\\w+\\.)?${escapeRegExp(column)}(?![\\w])`).test(outsideQuotes))
      if (named.length > 0) {
        throw new QueryRequestError(`Filtering on ${named.join(", ")} isn't allowed.`, 403)
      }
    }
  }

  const sql = query.sql.join("\n")
  for (const table of tables) {
    const protection = PROTECTED[table]
    if (!protection) continue
    const quoted = `"${table}"`
    if (protection.noCreate && new RegExp(`INSERT\\s+INTO\\s+${escapeRegExp(quoted)}`, "i").test(sql)) {
      throw new QueryRequestError(`New ${table} rows aren't added from the app - people sign up instead.`, 403)
    }
    if (new RegExp(`UPDATE\\s+${escapeRegExp(quoted)}`, "i").test(sql)) {
      const locked = readOnlyColumns(table).filter((column) => column !== "id" && body[column] !== undefined)
      if (locked.length > 0) {
        throw new QueryRequestError(`${locked.join(", ")} can't be changed from the app.`, 403)
      }
    }
  }
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
