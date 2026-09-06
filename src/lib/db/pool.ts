import { Pool } from "pg"

// One pool for the whole pod's lifetime - a pod only ever talks to the one
// database it was started for (the connection string is handed to it at
// startup, not chosen per-request), so there's no pool-per-client juggling
// to do here the way orchestration's own client-db module needs.
let pool: Pool | null = null

export function getPool(): Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL
    if (!connectionString) {
      throw new Error("DATABASE_URL is not set - this pod wasn't started with a database to serve.")
    }
    pool = new Pool({ connectionString })
  }
  return pool
}
