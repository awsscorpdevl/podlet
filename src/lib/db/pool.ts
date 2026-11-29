import { Pool, types } from "pg"

// Every "timestamp" (no tz) column orchestration's table sync creates
// (expiresAt, sentAt, ...) is populated with absolute-UTC values computed
// on the JS side, but Postgres's wire protocol strips timezone info for
// that type - node-postgres's default parser then reads it back using
// this process's OS-local timezone, which is only correct if this process
// happens to run in UTC. OID 1114 is "timestamp without time zone"; force
// it to parse as UTC so expiry/cooldown comparisons against `new Date()`
// stay correct regardless of the host machine's timezone.
types.setTypeParser(1114, (value) => new Date(value + "Z"))

// OID 1082 is "date" (e.g. dateOfBirth). It has no time at all, but the
// default parser turns it into a Date at LOCAL midnight - on a server in
// India, 2022-05-01 became 2022-04-30T18:30:00Z in every API response, so
// pages showed the day before. Kept as the plain "YYYY-MM-DD" text instead:
// what's stored is exactly what's sent.
types.setTypeParser(1082, (value) => value)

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
