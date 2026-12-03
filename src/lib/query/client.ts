// Calling a backend query from a page: POST /api/q/<id> with the request
// fields as the body. Works in the browser and on the server (pass the
// origin and the incoming cookie there - a server-side fetch doesn't carry
// the browser's cookies by itself).

export class QueryCallError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: Record<string, unknown>
  ) {
    super(message)
  }
}

export function queryUrl(queryId: string, origin = ""): string {
  return `${origin}/api/q/${encodeURIComponent(queryId)}`
}

export async function callQuery<T = unknown>(
  queryId: string,
  body: Record<string, unknown>,
  server?: { origin: string; cookie: string }
): Promise<T> {
  const res = await fetch(queryUrl(queryId, server?.origin), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(server ? { Cookie: server.cookie } : {}) },
    cache: "no-store",
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new QueryCallError(json?.error ?? "Request failed", res.status, json ?? {})
  }
  return json as T
}
