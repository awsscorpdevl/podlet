import { headers, cookies } from "next/headers"
import { redirect } from "next/navigation"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"
import { QueryProvider } from "./query-provider"
import { MainTable, type CombinedForms } from "./main-table"
import { RefreshOverlay, TableLink, TableRefreshProvider } from "./table-refresh"
import type { AssigneesConfig } from "./assignees-cell"
import { callerOf } from "@/lib/query/run"
import { buildClientConditions } from "./client-conditions"
import { orderColumns, type ChunkMetadata } from "./chunk-metadata"
import { queryUrl } from "@/lib/query/client"
import { OrchestrationAccessError, fetchQuery } from "@/lib/query/definitions"
import { describeTable } from "@/lib/query/table-meta"
import { parseFilterParam } from "./filter-param"
import { EnumTabs } from "./enum-tabs"
import type { PromoteConfig } from "./promote-dialog"
import type { FeeUpdateConfig } from "./fee-dialog"

// Rows/columns are still fetched server-side straight from
// sort/limit/page/filter in the URL (pagination below stays plain
// links, no client JS needed for that). The table itself, though, is
// MainTable - a client component, since bulk delete needs a checkbox
// per row and shared "is delete mode on, what's checked" state across
// the whole table plus the button beside "Create," and a Server
// Component can't hold that. Wrapped in QueryProvider so it (and each
// column header's UniqueFieldDropdown) has a QueryClient to fetch with.

const PAGE_SIZE_OPTIONS = [5, 10, 25, 50]

// The page's title and one message in place of the table (a refused or
// failed request).
function PageMessage({ title, message }: { title: string; message: string }) {
  return (
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto max-w-5xl">
        <h1 className="mb-4 text-xl sm:text-2xl font-bold text-admin-text">{title}</h1>
        <p className="rounded-xl border border-admin-border bg-admin-surface px-4 py-6 text-center text-admin-muted">
          {message}
        </p>
      </div>
    </div>
  )
}

// "KEYWORD(n)" -> n - both "LIMIT(n)" and "PAGE(n)" share this shape.
function parseNumberParam(raw: string | undefined, keyword: string): number | undefined {
  if (!raw) {
    return undefined
  }
  const match = raw.match(new RegExp(`^${keyword}\\((\\d+)\\)$`, "i"))
  return match ? Number(match[1]) : undefined
}

// The URL still encodes sort/filter/search as "SORT(...)"/"FILTER(...)"/
// "SEARCH(...)" text (UniqueFieldDropdown's own convention, untouched -
// buildHref below still writes it that way, and it's a fine, compact
// way to keep this state in a shareable URL). The backend no longer
// understands any of that though (see lib/query/request.ts), so these
// are parsed here, once, right before building the request - the same
// "direct values, not DSL text" shape EmbeddedDataTable's own local
// state never needed a parsing step for to begin with.
function parseSortDsl(raw: string): { field: string; direction: string }[] {
  const match = raw.match(/^SORT\((.*)\)$/i)
  const body = match ? match[1].trim() : ""
  if (!body) {
    return []
  }
  return body.split(",").map((entry) => {
    const [field, direction] = entry.split(":").map((part) => part.trim())
    return { field, direction: direction || "asc" }
  })
}


// "SEARCH(term:[*])" -> "term" - this app's own UniqueFieldDropdown
// always scopes to "*" (every known column), never one specific field.
function parseSearchDsl(raw: string): string {
  const match = raw.match(/^SEARCH\((.*)\)$/i)
  const colonIndex = match ? match[1].indexOf(":") : -1
  return colonIndex > 0 ? match![1].slice(0, colonIndex).trim() : ""
}

type TableSearchParams = { sort?: string; limit?: string; page?: string; filter?: string; search?: string }

export default async function BackendTablePage({
  params,
  searchParams,
}: {
  params: Promise<{ backendId: string }>
  searchParams: Promise<TableSearchParams>
}) {
  const { backendId } = await params
  return <ChunkTable backendId={backendId} requestName="get" searchParams={await searchParams} />
}

// The whole table (search, filters, sort, pages, create/update/delete) for
// one chunk, listing whatever "requestName" returns - "get" for the plain
// table, or a get-style request that joins more in (e.g. student-class's
// "get-with-details"). Columns the request adds from other tables are
// shown, but have no sort/filter header (those only work on the chunk's
// own columns). "title" defaults to the backendId. "hiddenColumns" are
// left off the table even though the rows carry them (e.g. timestamps).
export async function ChunkTable({
  backendId,
  requestName,
  ownerRequestName,
  assignees,
  title,
  hiddenColumns = [],
  columnOrder,
  combined,
  tabs,
  promote,
  feeUpdate,
  printDocuments,
  searchParams,
}: {
  // "Print document" for the owner: the ticked rows, with a document
  // designed on this list query (Documents). No one else gets it.
  printDocuments?: boolean
  // A "Fee" button on each card for the owner (see FeeDialog); no one else gets it.
  feeUpdate?: FeeUpdateConfig
  // See MainTable's own promote.
  promote?: PromoteConfig
  // One tab per value of an enum column (plus "All") above the table, each
  // filtering the list to that value - e.g. a tab per session. "valuesFrom"
  // is the table the column's enum belongs to when the list joins it in
  // (student-class details' session comes from academic-classes).
  tabs?: { column: string; valuesFrom?: string }
  backendId: string
  requestName: string
  // The owner gets this request instead (e.g. courses' "get-with-teachers",
  // with a column only the owner sees), plus "assignees" for that column.
  ownerRequestName?: string
  assignees?: AssigneesConfig
  title?: string
  hiddenColumns?: string[]
  // Columns to show first, in this order (the rest follow orderColumns'
  // default: names first, timestamps last). Ids are never shown.
  columnOrder?: string[]
  // See MainTable's own combined.
  combined?: CombinedForms
  searchParams: TableSearchParams
}) {
  const { sort, limit, page, filter, search } = searchParams

  const cookieStore = await cookies()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value

  const session = sessionId
    ? await getSession(sessionId).catch((error) => {
        if (error instanceof SessionStoreUnavailableError) return null
        throw error
      })
    : null

  if (!session) {
    redirect("/admin/auth/access-control/signin")
  }

  const headersList = await headers()
  const host = headersList.get("host")
  const protocol = headersList.get("x-forwarded-proto") ?? "http"
  const origin = `${protocol}://${host}`

  // These two fetches below go right back to this same Next.js server,
  // but a server-side fetch() is a brand-new outgoing request - it does
  // NOT inherit the browser's own incoming cookies the way a client
  // component's fetch would, so the session cookie has to be forwarded
  // by hand or /api/tables and /api/q see no session
  // at all (401, even though this very page already confirmed one
  // above).
  const forwardedCookie = headersList.get("cookie") ?? ""

  const currentLimit = parseNumberParam(limit, "LIMIT") ?? 10
  const currentPage = parseNumberParam(page, "PAGE") ?? 1

  // Search has no permission data of its own to scope "every readable
  // field" against (see client-conditions.ts's own comment) - this
  // fetch is what supplies that, the chunk's own declared columns under
  // its alias, same "alias.column" shape the row data itself uses.
  const metaRes = await fetch(`${origin}/api/tables/${encodeURIComponent(backendId)}`, {
    cache: "no-store",
    headers: { Cookie: forwardedCookie },
  })
  const metaBody = await metaRes.json()
  const metadata: ChunkMetadata | null = metaRes.ok ? (metaBody.metadata ?? null) : null

  // Which columns the list can sort/filter/search, and under which alias:
  // the list query's own sort field says - a joined query (e.g. student-
  // class's "get-with-details", "(SELECT ... JOIN ...) AS D") lists all of
  // its columns there, joined ones included; a plain table's query names
  // its table, so it's that table's columns. Its column dropdowns use the
  // query's own "<id>.distinct-values" when there is one.
  const isOwner = session.userAccountType === "owner"
  const activeRequest = isOwner && ownerRequestName ? ownerRequestName : requestName
  const listQueryId = `${backendId}.${activeRequest}`
  let listQuery: Awaited<ReturnType<typeof fetchQuery>>
  let ownDistinct: Awaited<ReturnType<typeof fetchQuery>>
  // The tabs' values: the column's enum values, read from the database.
  let tabColumns = metadata?.columns
  try {
    ;[listQuery, ownDistinct] = await Promise.all([
      fetchQuery(listQueryId),
      activeRequest === "get" ? Promise.resolve(null) : fetchQuery(`${listQueryId}.distinct-values`),
    ])
    if (tabs?.valuesFrom && tabs.valuesFrom !== backendId) {
      tabColumns = (
        await describeTable(tabs.valuesFrom, callerOf(session))
      )?.metadata.columns
    }
  } catch (error) {
    // Orchestration refused or couldn't be reached: say so, don't crash.
    if (error instanceof OrchestrationAccessError) {
      return <PageMessage title={title ?? backendId} message={error.message} />
    }
    throw error
  }
  const sortField = Object.values(listQuery?.request ?? {}).find((field) => field.type === "SORTING_LIST")
  const listAlias = sortField?.alias ?? metadata?.alias
  const filterColumns = sortField?.columns ?? metadata?.columns.map((column) => column.column)
  const distinctQueryId = ownDistinct ? ownDistinct.id : `${backendId}.distinct-values`
  const tabValues = tabs ? tabColumns?.find((column) => column.column === tabs.column)?.enumValues : undefined
  const tabField = tabs && listAlias ? `${listAlias}.${tabs.column}` : undefined

  const sortBy = sort ? parseSortDsl(sort) : []
  const filters = parseFilterParam(filter)
  const searchTerm = search ? parseSearchDsl(search) : ""
  const knownColumns = listAlias && filterColumns ? filterColumns.map((column) => `${listAlias}.${column}`) : []
  const clientConditions = buildClientConditions(filters, searchTerm, knownColumns)

  // One backend query, e.g. "students.get" - its body: sort, filter,
  // limit and offset (the URL's 1-based page turned into a row offset).
  const res = await fetch(queryUrl(listQueryId, origin), {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: forwardedCookie },
    cache: "no-store",
    body: JSON.stringify({
      ...(sortBy.length > 0 ? { sort: sortBy } : {}),
      ...(clientConditions ? { filter: clientConditions } : {}),
      limit: currentLimit,
      offset: (currentPage - 1) * currentLimit,
    }),
  })
  const body = await res.json()

  if (!res.ok) {
    return <PageMessage title={title ?? backendId} message={body?.error ?? "Request failed"} />
  }

  // Shaped by the route (the query's own outputType) - rows keyed by bare
  // column names, total already a number. See output-shaper.ts.
  // hiddenColumns: ones the member's role may not read (sent back empty) - left out.
  const { rows, total, hiddenColumns: roleHidden = [] } = body as {
    rows: Record<string, unknown>[]
    total: number
    hiddenColumns?: string[]
  }
  const allColumns = rows.length > 0 ? Object.keys(rows[0]) : []
  // A column flagged "ignoreInRead" (e.g. a primary key only needed
  // internally) still comes back in every row - MainTable's own
  // rowIdentityKey lookup reads straight off "rows", unaffected by this -
  // it's just not rendered as its own visible column.
  const columns = orderColumns(
    allColumns.filter(
      (column) =>
        !metadata?.columns.find((c) => c.column === column)?.ignoreInRead &&
        !hiddenColumns.includes(column) &&
        !roleHidden.includes(column)
    ),
    (column) => column,
    columnOrder
  )

  const totalCount = total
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
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto max-w-5xl">
        <TableRefreshProvider>
        <h1 className="mb-4 text-xl sm:text-2xl font-bold text-admin-text">{title ?? backendId}</h1>
        {/* Dimmed and locked while the list reloads (see table-refresh.tsx). */}
        <RefreshOverlay>
        {tabField && tabValues?.length ? (
          <EnumTabs field={tabField} values={tabValues} active={filters[tabField]} />
        ) : null}
        <QueryProvider>
          <MainTable
            backendId={backendId}
            alias={listAlias}
            columns={columns}
            rows={rows}
            ownColumns={filterColumns}
            distinctQueryId={distinctQueryId}
            promote={promote}
            feeUpdate={isOwner ? feeUpdate : undefined}
            printDocuments={isOwner && printDocuments ? { sourceQueryId: listQueryId, userId: session.userId } : undefined}
            combined={combined && { ...combined, formHidden: isOwner ? [] : (combined.ownerOnly ?? []) }}
            assignees={isOwner && ownerRequestName ? assignees : undefined}
          />
        </QueryProvider>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 text-sm text-admin-muted sm:gap-2">
            <span className="hidden sm:inline">Rows per page:</span>
            <span className="sm:hidden">Rows:</span>
            {PAGE_SIZE_OPTIONS.map((size) => (
              <TableLink
                key={size}
                href={buildHref({ limit: size, page: 1 })}
                className={`rounded px-2 py-1 ${size === currentLimit ? "bg-admin-primary-soft text-admin-primary-strong" : "hover:text-admin-text"}`}
              >
                {size}
              </TableLink>
            ))}
          </div>

          <div className="flex items-center gap-1 text-sm sm:gap-2">
            {hasPreviousPage ? (
              <TableLink href={buildHref({ page: currentPage - 1 })} className="rounded px-2 py-1 text-admin-text hover:bg-admin-surface-soft">
                <span aria-hidden>←</span> <span className="hidden sm:inline">Previous</span>
              </TableLink>
            ) : (
              <span className="rounded px-2 py-1 text-admin-muted"><span aria-hidden>←</span> <span className="hidden sm:inline">Previous</span></span>
            )}
            <span className="text-admin-muted">
              {currentPage}/{totalPages}
              <span className="hidden sm:inline"> ({totalCount} total)</span>
            </span>
            {hasNextPage ? (
              <TableLink href={buildHref({ page: currentPage + 1 })} className="rounded px-2 py-1 text-admin-text hover:bg-admin-surface-soft">
                <span className="hidden sm:inline">Next</span> <span aria-hidden>→</span>
              </TableLink>
            ) : (
              <span className="rounded px-2 py-1 text-admin-muted"><span className="hidden sm:inline">Next</span> <span aria-hidden>→</span></span>
            )}
          </div>
        </div>
        </RefreshOverlay>
        </TableRefreshProvider>
      </div>
    </div>
  )
}
