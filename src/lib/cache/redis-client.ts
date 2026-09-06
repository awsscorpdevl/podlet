import Redis from "ioredis"

// Each user gets their own Redis pod alongside their podlet, but it's not
// guaranteed to be up (or even configured via REDIS_URL) at any given
// moment. lazyConnect + no auto-retry means a down/missing Redis never
// blocks or crashes this process - callers check isRedisReady() /
// getRedisIfReady() and fall back to Postgres + the in-memory schema cache
// whenever it's not there.
let client: Redis | null = null

function getClient(): Redis | null {
  const url = process.env.REDIS_URL
  if (!url) return null

  if (!client) {
    client = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      retryStrategy: () => null,
    })
    client.on("error", () => {
      // swallowed - status stays out of "ready" and callers skip Redis
    })
    client.connect().catch(() => {
      // connection attempt failed - same as above, just skip Redis
    })
  }

  return client
}

export function isRedisReady(): boolean {
  return getClient()?.status === "ready"
}

export function getRedisIfReady(): Redis | null {
  const redis = getClient()
  return redis?.status === "ready" ? redis : null
}
