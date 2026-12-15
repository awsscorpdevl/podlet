import { cookies } from "next/headers"
import { NextRequest, NextResponse } from "next/server"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"
import { getPool } from "@/lib/db/pool"
import { StorageNotConfiguredError, deleteObject, ownKeyOf } from "@/lib/storage/s3"

// POST /api/documents/cleanup-images  { urls: [...] }  -> { deleted: [...] }
// After a document is saved, the designer sends the image links its last
// saved version had and the new one doesn't (a removed logo or background).
// Each is deleted from storage only if it's one of our own document uploads
// and no document uses it any more - checked here against the database, not
// taken on the browser's word. Owner only, like the designer.
const PREFIX = "podlet/DocumentTemplates/"

export async function POST(request: NextRequest) {
  try {
    const sessionId = (await cookies()).get(SESSION_COOKIE_NAME)?.value
    const session = sessionId ? await getSession(sessionId) : null
    if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 })
    if (session.userAccountType !== "owner") return NextResponse.json({ error: "Only the owner can do this." }, { status: 403 })

    const body = (await request.json().catch(() => ({}))) as { urls?: unknown }
    const urls = Array.isArray(body.urls) ? body.urls.filter((url): url is string => typeof url === "string").slice(0, 50) : []
    const candidates = urls.map((url) => ({ url, key: ownKeyOf(url, PREFIX) })).filter((c): c is { url: string; key: string } => c.key !== null)
    if (candidates.length === 0) return NextResponse.json({ deleted: [] })

    // Still used anywhere: as a background, or a logo in any layout.
    const inUse = await getPool().query<{ url: string }>(
      `SELECT u.url FROM unnest($1::text[]) AS u(url)
        WHERE EXISTS (SELECT 1 FROM "DocumentTemplates" t
                       WHERE t."backgroundUrl" = u.url
                          OR EXISTS (SELECT 1 FROM jsonb_array_elements(t.layout) e WHERE e->>'url' = u.url))`,
      [candidates.map((c) => c.url)]
    )
    const used = new Set(inUse.rows.map((row) => row.url))
    const deleted: string[] = []
    for (const candidate of candidates) {
      if (used.has(candidate.url)) continue
      await deleteObject(candidate.key)
      deleted.push(candidate.url)
    }
    return NextResponse.json({ deleted })
  } catch (error) {
    if (error instanceof SessionStoreUnavailableError || error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    console.error("[documents/cleanup-images]", error)
    return NextResponse.json({ error: "Cleanup failed." }, { status: 502 })
  }
}
