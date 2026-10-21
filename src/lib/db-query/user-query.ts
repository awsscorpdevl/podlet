import type { Pool } from "pg"
import { getPool } from "../db/pool"

// Mirrors the "User" table from orchestration's auth-schema template
// (see orchestration-backend/src/scripts/seed-templates.ts) - whatever
// client database this pod serves, if it adopted that template, has
// exactly these columns, physically double-quoted since orchestration's
// table sync always creates identifiers case-preserved (e.g. "User",
// "passwordHash"), never bare lowercase.
export interface DbUser {
  id: string
  uid: string | null
  email: string
  phone: string | null
  username: string | null
  passwordHash: string | null
  passwordChangedAt: Date | null
  isEmailVerified: boolean | null
  isPhoneVerified: boolean | null
  status: string | null
  userAccountType: string | null
  failedLoginAttempts: number | null
  lockUntil: Date | null
  lastLoginAt: Date | null
  firstName: string | null
  lastName: string | null
  fileId: string | null
  fileObjectKey: string | null
  timezone: string | null
  createdAt: Date
  updatedAt: Date
}

// The table's own name/columns, defined once as this class's source of
// truth - every query method below is built from this instead of
// hardcoding identifier strings inline, so a column rename only has to
// happen here.
const TABLE_NAME = "User"
const COLUMNS = {
  id: "id",
  uid: "uid",
  email: "email",
  phone: "phone",
  username: "username",
  passwordHash: "passwordHash",
  passwordChangedAt: "passwordChangedAt",
  isEmailVerified: "isEmailVerified",
  isPhoneVerified: "isPhoneVerified",
  status: "status",
  userAccountType: "userAccountType",
  failedLoginAttempts: "failedLoginAttempts",
  lockUntil: "lockUntil",
  lastLoginAt: "lastLoginAt",
  firstName: "firstName",
  lastName: "lastName",
  fileId: "fileId",
  fileObjectKey: "fileObjectKey",
  timezone: "timezone",
  createdAt: "createdAt",
  updatedAt: "updatedAt",
} as const

type UserColumn = keyof typeof COLUMNS

export interface CreateUserInput {
  uid: string
  email: string
  username: string
  passwordHash: string
  firstName: string | null
  lastName: string | null
  status: string
  userAccountType: string
}

export class UserQuery {
  constructor(private readonly pool: Pool = getPool()) {}

  private quote(identifier: string): string {
    return `"${identifier}"`
  }

  private table(): string {
    return this.quote(TABLE_NAME)
  }

  private col(name: UserColumn): string {
    return this.quote(COLUMNS[name])
  }

  static normalizeEmail(email: string): string {
    return email.toLowerCase().trim()
  }

  async findByEmail(email: string): Promise<DbUser | null> {
    const result = await this.pool.query<DbUser>(
      `SELECT * FROM ${this.table()} WHERE ${this.col("email")} = $1 LIMIT 1`,
      [UserQuery.normalizeEmail(email)]
    )
    return result.rows[0] ?? null
  }

  async recordFailedLogin(userId: string, attempts: number, lockUntil: Date | null): Promise<void> {
    // node-postgres serializes a raw Date parameter using this process's
    // local OS timezone (not UTC) when binding to a "timestamp without
    // time zone" column - passing an explicit ISO string instead bypasses
    // that and always stores true UTC wall-clock time, matching what the
    // fixed OID 1114 parser in ../db/pool.ts expects on the way back out.
    await this.pool.query(
      `UPDATE ${this.table()}
       SET ${this.col("failedLoginAttempts")} = $2, ${this.col("lockUntil")} = $3, ${this.col("updatedAt")} = now()
       WHERE ${this.col("id")} = $1`,
      [userId, attempts, lockUntil ? lockUntil.toISOString() : null]
    )
  }

  async recordSuccessfulLogin(userId: string): Promise<void> {
    await this.pool.query(
      `UPDATE ${this.table()}
       SET ${this.col("failedLoginAttempts")} = 0, ${this.col("lockUntil")} = NULL, ${this.col("lastLoginAt")} = now(), ${this.col("updatedAt")} = now()
       WHERE ${this.col("id")} = $1`,
      [userId]
    )
  }

  async existsByUsername(username: string): Promise<boolean> {
    const result = await this.pool.query(`SELECT 1 FROM ${this.table()} WHERE ${this.col("username")} = $1 LIMIT 1`, [
      username,
    ])
    return (result.rowCount ?? 0) > 0
  }

  // "id" is never in this list - the column has its own DB-side default
  // now (a prefixed, incrementing sequence - see orchestration-backend's
  // ClientTableSyncService and this table's own auth-schema template),
  // and an explicit value here would always win over that default
  // regardless of what it is. "RETURNING *" is what hands the generated
  // id back to the caller instead.
  async create(input: CreateUserInput): Promise<DbUser> {
    const result = await this.pool.query<DbUser>(
      `INSERT INTO ${this.table()}
         (${this.col("uid")}, ${this.col("email")}, ${this.col("username")}, ${this.col("passwordHash")}, ${this.col("firstName")}, ${this.col("lastName")}, ${this.col("status")}, ${this.col("userAccountType")}, ${this.col("isEmailVerified")}, ${this.col("createdAt")}, ${this.col("updatedAt")})
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, now(), now())
       RETURNING *`,
      [
        input.uid,
        UserQuery.normalizeEmail(input.email),
        input.username,
        input.passwordHash,
        input.firstName,
        input.lastName,
        input.status,
        input.userAccountType,
      ]
    )
    return result.rows[0]
  }

  async deleteById(id: string): Promise<void> {
    await this.pool.query(`DELETE FROM ${this.table()} WHERE ${this.col("id")} = $1`, [id])
  }

  async verifyEmail(userId: string): Promise<void> {
    await this.pool.query(
      `UPDATE ${this.table()} SET ${this.col("isEmailVerified")} = true, ${this.col("updatedAt")} = now() WHERE ${this.col("id")} = $1`,
      [userId]
    )
  }

  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    await this.pool.query(
      `UPDATE ${this.table()}
       SET ${this.col("passwordHash")} = $2, ${this.col("passwordChangedAt")} = now(), ${this.col("failedLoginAttempts")} = 0, ${this.col("lockUntil")} = NULL, ${this.col("updatedAt")} = now()
       WHERE ${this.col("id")} = $1`,
      [userId, passwordHash]
    )
  }

  // A row that never got past email verification never became a real
  // account - re-signing up with the same email just refreshes it in
  // place instead of bouncing the user off a stuck, unusable row.
  async updateForSignupRetry(
    id: string,
    input: {
      passwordHash: string
      firstName: string | null
      lastName: string | null
      userAccountType: string
    }
  ): Promise<DbUser> {
    const result = await this.pool.query<DbUser>(
      `UPDATE ${this.table()}
       SET ${this.col("passwordHash")} = $2, ${this.col("firstName")} = $3, ${this.col("lastName")} = $4, ${this.col("userAccountType")} = $5, ${this.col("updatedAt")} = now()
       WHERE ${this.col("id")} = $1
       RETURNING *`,
      [id, input.passwordHash, input.firstName, input.lastName, input.userAccountType]
    )
    return result.rows[0]
  }
}
