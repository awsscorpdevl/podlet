import Redis from "ioredis"

// Each user gets their own Redis pod alongside their podlet, but it's not
// guaranteed to be up (or even configured via REDIS_URL) at any given
// moment. lazyConnect + no auto-retry means a down/missing Redis never
// blocks or crashes this process - callers await getRedisIfReady() and
// fall back (schema cache falls back to Postgres; sessions fail closed)
// whenever it's not there.
let client: Redis | null = null
let connectPromise: Promise<unknown> | null = null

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
    connectPromise = client.connect().catch(() => {
      // connection attempt failed - same as above, just skip Redis
    })
  }

  return client
}

export function isRedisReady(): boolean {
  return getClient()?.status === "ready"
}

// Awaits the in-flight lazy connect (if any) before checking readiness.
// Without this, the very first call right after cold start would always
// lose the race against connect() and wrongly report Redis as down.
export async function getRedisIfReady(): Promise<Redis | null> {
  const redis = getClient()
  if (!redis) return null
  if (redis.status !== "ready" && connectPromise) {
    await connectPromise
  }
  return redis.status === "ready" ? redis : null
}
