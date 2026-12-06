import type { BackendQuery } from "./types"

// Where queries come from: orchestration-backend's /backend-queries, as the
// account whose pod token this pod has (ORCHESTRATION_POD_TOKEN - made on
// orchestration's "Pod token" page; server side only, never NEXT_PUBLIC_).
//
// Answers are kept in memory for ORCHESTRATION_CACHE_TTL_SECONDS (default
// 60), so most requests don't wait on orchestration - an admin's edit
// there shows up here within that time.
const ORCHESTRATION_BACKEND_URL = process.env.ORCHESTRATION_BACKEND_URL ?? "http://localhost:8001"
const CACHE_TTL_MS = Number(process.env.ORCHESTRATION_CACHE_TTL_SECONDS ?? 60) * 1000

const cache = new Map<string, { at: number; value: Promise<unknown> }>()

// One fetch per URL per TTL. A failed fetch isn't kept, so the next request
// tries again straight away.
function cached<T>(url: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(url)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value as Promise<T>
  const value = load()
  cache.set(url, { at: Date.now(), value })
  value.catch(() => {
    if (cache.get(url)?.value === value) cache.delete(url)
  })
  return value
}

// Why this pod can't get its queries from orchestration - with a message
// for the people using the app (they can't fix it themselves; the
// orchestration admin can). The technical reason goes to the server log.
export class OrchestrationAccessError extends Error {
  constructor(
    readonly reason: "revoked" | "not-connected" | "unreachable",
    readonly status: number,
    message: string,
    technical: string
  ) {
    super(message)
    console.error(`orchestration access: ${reason} - ${technical}`)
  }
}

function authHeaders(): HeadersInit {
  const token = process.env.ORCHESTRATION_POD_TOKEN
  if (!token) {
    throw new OrchestrationAccessError(
      "not-connected",
      503,
      "This app isn't connected to Orchestration yet. Please contact the orchestration admin to set it up.",
      "ORCHESTRATION_POD_TOKEN is not set - make one on orchestration's Pod token page and put it in this pod's env."
    )
  }
  return { Authorization: `Bearer ${token}` }
}

async function get(url: string): Promise<Response> {
  const headers = authHeaders()
  let res: Response
  try {
    res = await fetch(url, { cache: "no-store", headers })
  } catch (error) {
    throw new OrchestrationAccessError(
      "unreachable",
      503,
      "Orchestration can't be reached right now. Please try again in a moment.",
      `${url}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  if (res.status === 401) {
    throw new OrchestrationAccessError(
      "revoked",
      403,
      "Your access has been revoked by the orchestration admin. Please contact them to restore it.",
      "orchestration refused ORCHESTRATION_POD_TOKEN - it was deleted or regenerated on the Pod token page."
    )
  }
  return res
}

/** One query by id, or null if there's none with that id. */
export function fetchQuery(id: string): Promise<BackendQuery | null> {
  const url = `${ORCHESTRATION_BACKEND_URL}/backend-queries/${encodeURIComponent(id)}`
  return cached(url, async () => {
    const res = await get(url)
    if (res.status === 404) return null
    if (!res.ok) {
      throw new Error(`orchestration-backend: failed to fetch query "${id}" (${res.status})`)
    }
    return ((await res.json()) as { data: BackendQuery }).data
  })
}

/** Every query (for listing what a table offers). */
export function fetchAllQueries(): Promise<BackendQuery[]> {
  const url = `${ORCHESTRATION_BACKEND_URL}/backend-queries`
  return cached(url, async () => {
    const res = await get(url)
    if (!res.ok) {
      throw new Error(`orchestration-backend: failed to fetch queries (${res.status})`)
    }
    return ((await res.json()) as { data: BackendQuery[] }).data
  })
}
