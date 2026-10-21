import type { Pool } from "pg"
import { getPool } from "../db/pool"

// Mirrors the "UserOtp" table from orchestration's auth-schema template
// (see orchestration-backend/src/scripts/seed-templates.ts).
export interface DbUserOtp {
  id: string
  userId: string
  purpose: string
  otpHash: string
  expiresAt: Date
  sentAt: Date
  attempts: number
  createdAt: Date
  updatedAt: Date
}

// The table's own name/columns, defined once as this class's source of
// truth - every query method below is built from this instead of
// hardcoding identifier strings inline.
const TABLE_NAME = "UserOtp"
const COLUMNS = {
  id: "id",
  userId: "userId",
  purpose: "purpose",
  otpHash: "otpHash",
  expiresAt: "expiresAt",
  sentAt: "sentAt",
  attempts: "attempts",
  createdAt: "createdAt",
  updatedAt: "updatedAt",
} as const

type UserOtpColumn = keyof typeof COLUMNS

export class UserOtpQuery {
  constructor(private readonly pool: Pool = getPool()) {}

  private quote(identifier: string): string {
    return `"${identifier}"`
  }

  private table(): string {
    return this.quote(TABLE_NAME)
  }

  private col(name: UserOtpColumn): string {
    return this.quote(COLUMNS[name])
  }

  async findByUserAndPurpose(userId: string, purpose: string): Promise<DbUserOtp | null> {
    const result = await this.pool.query<DbUserOtp>(
      `SELECT * FROM ${this.table()} WHERE ${this.col("userId")} = $1 AND ${this.col("purpose")} = $2 LIMIT 1`,
      [userId, purpose]
    )
    return result.rows[0] ?? null
  }

  // No physical unique constraint on (userId, purpose) to lean on for
  // ON CONFLICT, so this upserts by hand: update the existing row if one
  // exists, otherwise insert.
  //
  // expiresAt/sentAt are serialized to ISO strings before binding - a raw
  // Date parameter gets formatted by node-postgres using this process's
  // local OS timezone (not UTC) when the target is a "timestamp without
  // time zone" column, which would drift against the fixed OID 1114
  // parser in ../db/pool.ts on the way back out.
  // "id" is never in the INSERT below - same reasoning as UserQuery's own
  // create() - the column has its own DB-side generated default now, and
  // an explicit value would always override it.
  async upsert(input: {
    userId: string
    purpose: string
    otpHash: string
    expiresAt: Date
    sentAt: Date
  }): Promise<void> {
    const expiresAt = input.expiresAt.toISOString()
    const sentAt = input.sentAt.toISOString()
    const existing = await this.findByUserAndPurpose(input.userId, input.purpose)
    if (existing) {
      await this.pool.query(
        `UPDATE ${this.table()}
         SET ${this.col("otpHash")} = $2, ${this.col("expiresAt")} = $3, ${this.col("sentAt")} = $4, ${this.col("attempts")} = 0, ${this.col("updatedAt")} = now()
         WHERE ${this.col("id")} = $1`,
        [existing.id, input.otpHash, expiresAt, sentAt]
      )
      return
    }
    await this.pool.query(
      `INSERT INTO ${this.table()}
         (${this.col("userId")}, ${this.col("purpose")}, ${this.col("otpHash")}, ${this.col("expiresAt")}, ${this.col("sentAt")}, ${this.col("attempts")}, ${this.col("createdAt")}, ${this.col("updatedAt")})
       VALUES ($1, $2, $3, $4, $5, 0, now(), now())`,
      [input.userId, input.purpose, input.otpHash, expiresAt, sentAt]
    )
  }

  async incrementAttempts(id: string): Promise<void> {
    await this.pool.query(
      `UPDATE ${this.table()} SET ${this.col("attempts")} = ${this.col("attempts")} + 1, ${this.col("updatedAt")} = now() WHERE ${this.col("id")} = $1`,
      [id]
    )
  }

  async deleteById(id: string): Promise<void> {
    await this.pool.query(`DELETE FROM ${this.table()} WHERE ${this.col("id")} = $1`, [id])
  }

  async deleteByUserAndPurpose(userId: string, purpose: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM ${this.table()} WHERE ${this.col("userId")} = $1 AND ${this.col("purpose")} = $2`,
      [userId, purpose]
    )
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.pool.query(`DELETE FROM ${this.table()} WHERE ${this.col("userId")} = $1`, [userId])
  }
}
