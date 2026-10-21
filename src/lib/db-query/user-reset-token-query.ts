import type { Pool } from "pg"
import { getPool } from "../db/pool"

// Mirrors the "UserResetToken" table from orchestration's auth-schema
// template (see orchestration-backend/src/scripts/seed-templates.ts).
export interface DbUserResetToken {
  id: string
  userId: string
  purpose: string
  tokenHash: string
  expiresAt: Date
  createdAt: Date
  updatedAt: Date
}

// The table's own name/columns, defined once as this class's source of
// truth - every query method below is built from this instead of
// hardcoding identifier strings inline.
const TABLE_NAME = "UserResetToken"
const COLUMNS = {
  id: "id",
  userId: "userId",
  purpose: "purpose",
  tokenHash: "tokenHash",
  expiresAt: "expiresAt",
  createdAt: "createdAt",
  updatedAt: "updatedAt",
} as const

type UserResetTokenColumn = keyof typeof COLUMNS

export class UserResetTokenQuery {
  constructor(private readonly pool: Pool = getPool()) {}

  private quote(identifier: string): string {
    return `"${identifier}"`
  }

  private table(): string {
    return this.quote(TABLE_NAME)
  }

  private col(name: UserResetTokenColumn): string {
    return this.quote(COLUMNS[name])
  }

  async findByUserAndPurpose(userId: string, purpose: string): Promise<DbUserResetToken | null> {
    const result = await this.pool.query<DbUserResetToken>(
      `SELECT * FROM ${this.table()} WHERE ${this.col("userId")} = $1 AND ${this.col("purpose")} = $2 LIMIT 1`,
      [userId, purpose]
    )
    return result.rows[0] ?? null
  }

  // No physical unique constraint on (userId, purpose) to lean on for
  // ON CONFLICT, so this upserts by hand: update the existing row if one
  // exists, otherwise insert.
  //
  // expiresAt is serialized to an ISO string before binding - a raw Date
  // parameter gets formatted by node-postgres using this process's local
  // OS timezone (not UTC) when the target is a "timestamp without time
  // zone" column, which would drift against the fixed OID 1114 parser in
  // ../db/pool.ts on the way back out.
  // "id" is never in the INSERT below - same reasoning as UserQuery's own
  // create() - the column has its own DB-side generated default now, and
  // an explicit value would always override it.
  async upsert(input: {
    userId: string
    purpose: string
    tokenHash: string
    expiresAt: Date
  }): Promise<void> {
    const expiresAt = input.expiresAt.toISOString()
    const existing = await this.findByUserAndPurpose(input.userId, input.purpose)
    if (existing) {
      await this.pool.query(
        `UPDATE ${this.table()}
         SET ${this.col("tokenHash")} = $2, ${this.col("expiresAt")} = $3, ${this.col("updatedAt")} = now()
         WHERE ${this.col("id")} = $1`,
        [existing.id, input.tokenHash, expiresAt]
      )
      return
    }
    await this.pool.query(
      `INSERT INTO ${this.table()}
         (${this.col("userId")}, ${this.col("purpose")}, ${this.col("tokenHash")}, ${this.col("expiresAt")}, ${this.col("createdAt")}, ${this.col("updatedAt")})
       VALUES ($1, $2, $3, $4, now(), now())`,
      [input.userId, input.purpose, input.tokenHash, expiresAt]
    )
  }

  async deleteByUserAndPurpose(userId: string, purpose: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM ${this.table()} WHERE ${this.col("userId")} = $1 AND ${this.col("purpose")} = $2`,
      [userId, purpose]
    )
  }
}
