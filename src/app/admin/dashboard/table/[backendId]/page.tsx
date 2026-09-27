import Link from "next/link"
import { headers, cookies } from "next/headers"
import { redirect } from "next/navigation"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"
import { QueryProvider } from "./query-provider"
import { MainTable } from "./main-table"

// Rows/columns are still fetched server-side straight from
// sort/limit/page/filter in the URL (pagination below stays plain
// links, no client JS needed for that). The table itself, though, is
// MainTable - a client component, since bulk delete needs a checkbox
// per row and shared "is delete mode on, what's checked" state across
// the whole table plus the button beside "Create," and a Server
// Component can't hold that. Wrapped in QueryProvider so it (and each
// column header's UniqueFieldDropdown) has a QueryClient to fetch with.

const PAGE_SIZE_OPTIONS = [5, 10, 25, 50]

// "KEYWORD(n)" -> n - both "LIMIT(n)" and "PAGE(n)" share this shape.
function parseNumberParam(raw: string | undefined, keyword: string): number | undefined {
  if (!raw) {
    return undefined
  }
  const match = raw.match(new RegExp(`^${keyword}\\((\\d+)\\)$`, "i"))
  return match ? Number(match[1]) : undefined
}

export default async function BackendTablePage({
  params,
  searchParams,
}: {
  params: Promise<{ backendId: string }>
  searchParams: Promise<{ sort?: string; limit?: string; page?: string; filter?: string; search?: string }>
}) {
  const { backendId } = await params
  const { sort, limit, page, filter, search } = await searchParams

  const cookieStore = await cookies()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value

  const session = sessionId
    ? await getSession(sessionId).catch((error) => {
        if (error instanceof SessionStoreUnavailableError) return null
        throw error
      })
    : null

  if (!session) {
    redirect("/admin/auth/signin")
  }

  const headersList = await headers()
  const host = headersList.get("host")
  const protocol = headersList.get("x-forwarded-proto") ?? "http"
  const origin = `${protocol}://${host}`

  const currentLimit = parseNumberParam(limit, "LIMIT") ?? 10
  const currentPage = parseNumberParam(page, "PAGE") ?? 1

  // The dynamic-api route is POST-only now - a "requestName" in the
  // body picks which of the resource's named queries to run, and for
  // "get" every guard-relevant value (userId/sort/limit/page/filter)
  // travels in that same body instead of the URL query string.
  const res = await fetch(`${origin}/api/dynamic-api/${encodeURIComponent(backendId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({
      requestName: "get",
      userId: "demo-user",
      ...(sort ? { sort } : {}),
      ...(filter ? { filter } : {}),
      ...(search ? { search } : {}),
      limit: `LIMIT(${currentLimit})`,
      page: `PAGE(${currentPage})`,
    }),
  })
  const body = await res.json()

  if (!res.ok) {
    return (
      <div className="min-h-svh bg-admin-bg p-6">
        <div className="mx-auto max-w-5xl">
          <h1 className="mb-4 text-2xl font-bold text-admin-text">{backendId}</h1>
          <p className="rounded-xl border border-admin-border bg-admin-surface px-4 py-6 text-center text-admin-muted">
            {body?.error ?? "Request failed"}
          </p>
        </div>
      </div>
    )
  }

  const [rows, countRows] = body as [Record<string, unknown>[], Record<string, unknown>[]]
  const columns = rows.length > 0 ? Object.keys(rows[0]) : []

  const totalCount = Number(countRows?.[0]?.count ?? 0)
  const totalPages = Math.max(1, Math.ceil(totalCount / currentLimit))
  const hasNextPage = currentPage < totalPages
  const hasPreviousPage = currentPage > 1

  function buildHref(overrides: { limit?: number; page?: number }): string {
    const query = new URLSearchParams()
    if (sort) {
      query.set("sort", sort)
    }
    if (filter) {
      query.set("filter", filter)
    }
    if (search) {
      query.set("search", search)
    }
    query.set("limit", `LIMIT(${overrides.limit ?? currentLimit})`)
    query.set("page", `PAGE(${overrides.page ?? currentPage})`)
    return `?${query.toString()}`
  }

  return (
    <div className="min-h-svh bg-admin-bg p-6">
      <div className="mx-auto max-w-5xl">
        <h1 className="mb-4 text-2xl font-bold text-admin-text">{backendId}</h1>
        <QueryProvider>
          <MainTable backendId={backendId} columns={columns} rows={rows} />
        </QueryProvider>

        <div className="mt-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm text-admin-muted">
            <span>Rows per page:</span>
            {PAGE_SIZE_OPTIONS.map((size) => (
              <Link
                key={size}
                href={buildHref({ limit: size, page: 1 })}
                className={`rounded px-2 py-1 ${size === currentLimit ? "bg-admin-primary-soft text-admin-primary-strong" : "hover:text-admin-text"}`}
              >
                {size}
              </Link>
            ))}
          </div>

          <div className="flex items-center gap-2 text-sm">
            {hasPreviousPage ? (
              <Link href={buildHref({ page: currentPage - 1 })} className="rounded px-2 py-1 text-admin-text hover:bg-admin-surface-soft">
                {"← Previous"}
              </Link>
            ) : (
              <span className="rounded px-2 py-1 text-admin-muted">{"← Previous"}</span>
            )}
            <span className="text-admin-muted">
              Page {currentPage} of {totalPages} ({totalCount} total)
            </span>
            {hasNextPage ? (
              <Link href={buildHref({ page: currentPage + 1 })} className="rounded px-2 py-1 text-admin-text hover:bg-admin-surface-soft">
                {"Next →"}
              </Link>
            ) : (
              <span className="rounded px-2 py-1 text-admin-muted">{"Next →"}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
