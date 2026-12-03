import type { BackendQuery } from "./types"

// Where queries come from: orchestration-backend's /backend-queries,
// fetched fresh on every request (same as the old backend chunks), so an
// admin's edit applies straight away.
const ORCHESTRATION_BACKEND_URL = process.env.ORCHESTRATION_BACKEND_URL ?? "http://localhost:8001"

/** One query by id, or null if there's none with that id. */
export async function fetchQuery(id: string): Promise<BackendQuery | null> {
  const res = await fetch(`${ORCHESTRATION_BACKEND_URL}/backend-queries/${encodeURIComponent(id)}`, {
    cache: "no-store",
  })
  if (res.status === 404) return null
  if (!res.ok) {
    throw new Error(`orchestration-backend: failed to fetch query "${id}" (${res.status})`)
  }
  return ((await res.json()) as { data: BackendQuery }).data
}

/** Every query (for listing what a table offers). */
export async function fetchAllQueries(): Promise<BackendQuery[]> {
  const res = await fetch(`${ORCHESTRATION_BACKEND_URL}/backend-queries`, { cache: "no-store" })
  if (!res.ok) {
    throw new Error(`orchestration-backend: failed to fetch queries (${res.status})`)
  }
  return ((await res.json()) as { data: BackendQuery[] }).data
}
