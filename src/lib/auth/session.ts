import { randomBytes } from "node:crypto"
import { getRedisIfReady } from "../cache/redis-client"

export interface SessionData {
  userId: string
  email: string
  createdAt: string
  // The real account's own User.userAccountType ("owner" vs anything
  // else) - captured once at signin so the permission guard can tell
  // an owner apart from a normal user without an extra DB query on
  // every request. See lib/query/request.ts's own owner-bypass logic.
  userAccountType: string | null
  // The role a member works as right now, when they have more than one
  // (picked on /admin/choose-role) - every page and query then runs as it.
  // Checked against their scopes on each use, so it can't grant anything.
  activeRole?: string | null
}

const SESSION_KEY_PREFIX = "podlet:session:"
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7 // 7 days
export const SESSION_COOKIE_NAME = "podlet_session"

// Sessions live only in Redis - there's no Postgres fallback table for
// them. Unlike SchemaCache (where a down Redis just means "skip the warm
// start"), a down Redis here means auth genuinely can't work: callers
// should surface this as a clear 503, not a confusing "invalid session".
export class SessionStoreUnavailableError extends Error {
  constructor() {
    super("Session store (Redis) is not connected - cannot create or read sessions.")
    this.name = "SessionStoreUnavailableError"
  }
}

async function requireRedis() {
  const redis = await getRedisIfReady()
  if (!redis) throw new SessionStoreUnavailableError()
  return redis
}

export async function createSession(data: Omit<SessionData, "createdAt">): Promise<string> {
  const redis = await requireRedis()
  const sessionId = randomBytes(32).toString("hex")
  const session: SessionData = { ...data, createdAt: new Date().toISOString() }
  await redis.set(SESSION_KEY_PREFIX + sessionId, JSON.stringify(session), "EX", SESSION_TTL_SECONDS)
  return sessionId
}

export async function getSession(sessionId: string): Promise<SessionData | null> {
  const redis = await requireRedis()
  const raw = await redis.get(SESSION_KEY_PREFIX + sessionId)
  if (!raw) return null
  try {
    return JSON.parse(raw) as SessionData
  } catch {
    return null
  }
}

export async function destroySession(sessionId: string): Promise<void> {
  const redis = await requireRedis()
  await redis.del(SESSION_KEY_PREFIX + sessionId)
}

/** Changes a session in place, keeping its expiry. */
export async function updateSession(sessionId: string, patch: Partial<Omit<SessionData, "createdAt">>): Promise<void> {
  const redis = await requireRedis()
  const current = await getSession(sessionId)
  if (!current) return
  await redis.set(SESSION_KEY_PREFIX + sessionId, JSON.stringify({ ...current, ...patch }), "KEEPTTL")
}
