"use client"

import { Suspense, useMemo } from "react"
import { useSearchParams } from "next/navigation"
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2Icon } from "lucide-react"
import { isOwner as isOwnerUser, useSession } from "@/lib/session"
import { queryUrl } from "@/lib/query/client"
import { QueryProvider } from "./query-provider"
import { MainTable, type CombinedForms } from "./main-table"
import { RefreshOverlay, TableLink, TableRefreshProvider } from "./table-refresh"
import type { AssigneesConfig } from "./assignees-cell"
import { buildClientConditions } from "./client-conditions"
import { fetchChunkMetadata, orderColumns, type ChunkMetadata } from "./chunk-metadata"
import { parseFilterParam } from "./filter-param"
import { EnumTabs } from "./enum-tabs"
import type { PromoteConfig } from "./promote-dialog"
import type { FeeUpdateConfig } from "./fee-dialog"

// The whole table (search, filters, sort, pages, create/update/delete) for
// one chunk, loaded in the browser from podlet-backend: the table's columns
// (/api/tables/<name>), the list query's description (GET /api/q/<id>) and
// its rows (POST /api/q/<id>). Sort / limit / page / filter / search live in
// the URL (shareable, back button works); changing them re-reads the rows.
// MainTable is the table itself (bulk delete needs a checkbox per row and
// shared "what's checked" state across the table).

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

function PageLoading({ title }: { title: string }) {
  return (
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto max-w-5xl">
        <h1 className="mb-4 text-xl sm:text-2xl font-bold text-admin-text">{title}</h1>
        <div className="flex justify-center py-16" aria-busy>
          <Loader2Icon aria-label="Loading" className="size-6 animate-spin text-admin-muted" />
        </div>
      </div>
    </div>
  )
}

// "KEYWORD(n)" -> n - both "LIMIT(n)" and "PAGE(n)" share this shape.
function parseNumberParam(raw: string | null, keyword: string): number | undefined {
  if (!raw) {
    return undefined
  }
  const match = raw.match(new RegExp(`^${keyword}\\((\\d+)\\)$`, "i"))
  return match ? Number(match[1]) : undefined
}

// The URL encodes sort/filter/search as "SORT(...)"/"FILTER(...)"/
// "SEARCH(...)" text (UniqueFieldDropdown's own convention - a compact way
// to keep this state in a shareable URL). The backend wants direct values,
// so these are parsed here, once, right before building the request.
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

// What GET /api/q/<id> tells about a query - only what the table needs.
interface QueryDescription {
  id: string
  request: Record<string, { type: string; alias?: string; columns?: string[] }>
}

class PageError extends Error {}

/** A query's description; null when there's no such query. */
async function fetchQueryDescription(queryId: string): Promise<QueryDescription | null> {
  const res = await fetch(`/api/q/${encodeURIComponent(queryId)}`, { cache: "no-store" })
  if (res.status === 404) return null
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new PageError(body?.error ?? "Request failed")
  return body as QueryDescription
}

export interface ChunkTableProps {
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
  // (enrollments' session comes from courses).
  tabs?: { column: string; valuesFrom?: string }
  backendId: string
  // What the list shows: "get" for the plain table, or a get-style request
  // that joins more in (e.g. enrollments' "get-with-details"). Columns it
  // adds from other tables are shown, but have no sort/filter header.
  requestName: string
  // The owner gets this request instead (e.g. courses' "get-with-teachers",
  // with a column only the owner sees), plus "assignees" for that column.
  ownerRequestName?: string
  assignees?: AssigneesConfig
  // Defaults to the backendId.
  title?: string
  // Left off the table even though the rows carry them (e.g. timestamps).
  hiddenColumns?: string[]
  // Columns to show first, in this order (the rest follow orderColumns'
  // default: names first, timestamps last). Ids are never shown.
  columnOrder?: string[]
  // See MainTable's own combined.
  combined?: CombinedForms
}

export function ChunkTable(props: ChunkTableProps) {
  // useSearchParams needs a Suspense boundary in a static build.
  return (
    <QueryProvider>
      <Suspense fallback={<PageLoading title={props.title ?? props.backendId} />}>
        <ChunkTableBody {...props} />
      </Suspense>
    </QueryProvider>
  )
}

function ChunkTableBody({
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
}: ChunkTableProps) {
  const user = useSession()
  const isOwner = isOwnerUser(user)
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const shownTitle = title ?? backendId

  const sort = searchParams.get("sort") ?? undefined
  const filter = searchParams.get("filter") ?? undefined
  const search = searchParams.get("search") ?? undefined
  const currentLimit = parseNumberParam(searchParams.get("limit"), "LIMIT") ?? 10
  const currentPage = parseNumberParam(searchParams.get("page"), "PAGE") ?? 1

  const activeRequest = isOwner && ownerRequestName ? ownerRequestName : requestName
  const listQueryId = `${backendId}.${activeRequest}`

  // What the table is: its columns, the list query's sortable/filterable
  // columns and alias, its column dropdowns' query, and the tabs' values.
  const setup = useQuery({
    queryKey: ["chunk-setup", backendId, listQueryId, tabs?.valuesFrom ?? null],
    queryFn: async () => {
      const [metadata, listQuery, ownDistinct, tabMetadata] = await Promise.all([
        fetchChunkMetadata(backendId).catch((): ChunkMetadata | null => null),
        fetchQueryDescription(listQueryId),
        activeRequest === "get" ? Promise.resolve(null) : fetchQueryDescription(`${listQueryId}.distinct-values`),
        tabs?.valuesFrom && tabs.valuesFrom !== backendId
          ? fetchChunkMetadata(tabs.valuesFrom).catch(() => null)
          : Promise.resolve(undefined),
      ])
      return { metadata, listQuery, ownDistinct, tabMetadata }
    },
    staleTime: 60_000,
  })

  const metadata = setup.data?.metadata ?? null
  const sortField = Object.values(setup.data?.listQuery?.request ?? {}).find((field) => field.type === "SORTING_LIST")
  const listAlias = sortField?.alias ?? metadata?.alias
  const filterColumns = sortField?.columns ?? metadata?.columns.map((column) => column.column)
  const distinctQueryId = setup.data?.ownDistinct ? setup.data.ownDistinct.id : `${backendId}.distinct-values`
  const tabColumns = setup.data?.tabMetadata === undefined ? metadata?.columns : setup.data.tabMetadata?.columns
  const tabValues = tabs ? tabColumns?.find((column) => column.column === tabs.column)?.enumValues : undefined
  const tabField = tabs && listAlias ? `${listAlias}.${tabs.column}` : undefined
  const filters = useMemo(() => parseFilterParam(filter), [filter])

  // One backend query, e.g. "students.get" - its body: sort, filter, limit
  // and offset (the URL's 1-based page turned into a row offset).
  const requestBody = useMemo(() => {
    const sortBy = sort ? parseSortDsl(sort) : []
    const searchTerm = search ? parseSearchDsl(search) : ""
    const knownColumns = listAlias && filterColumns ? filterColumns.map((column) => `${listAlias}.${column}`) : []
    const clientConditions = buildClientConditions(filters, searchTerm, knownColumns)
    return {
      ...(sortBy.length > 0 ? { sort: sortBy } : {}),
      ...(clientConditions ? { filter: clientConditions } : {}),
      limit: currentLimit,
      offset: (currentPage - 1) * currentLimit,
    }
  }, [sort, search, listAlias, filterColumns, filters, currentLimit, currentPage])

  const rowsQuery = useQuery({
    queryKey: ["chunk-rows", listQueryId, requestBody],
    enabled: setup.isSuccess,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const res = await fetch(queryUrl(listQueryId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(requestBody),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new PageError(body?.error ?? "Request failed")
      // Shaped by the backend (the query's own outputType) - rows keyed by
      // bare column names, total already a number. hiddenColumns: ones the
      // member's role may not read (sent back empty) - left out.
      return body as { rows: Record<string, unknown>[]; total: number; hiddenColumns?: string[] }
    },
  })

  if (setup.isError || rowsQuery.isError) {
    const error = setup.error ?? rowsQuery.error
    return <PageMessage title={shownTitle} message={error instanceof Error ? error.message : "Request failed"} />
  }
  if (!rowsQuery.data) {
    return <PageLoading title={shownTitle} />
  }

  const { rows, total, hiddenColumns: roleHidden = [] } = rowsQuery.data
  const allColumns = rows.length > 0 ? Object.keys(rows[0]) : []
  // A column flagged "ignoreInRead" (e.g. a primary key only needed
  // internally) still comes back in every row - MainTable's own
  // rowIdentityKey lookup reads straight off "rows" - it's just not
  // rendered as its own visible column.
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

  // Keeps every other URL value (the table picked, sort, filter, search).
  function buildHref(overrides: { limit?: number; page?: number }): string {
    const query = new URLSearchParams(searchParams.toString())
    query.set("limit", `LIMIT(${overrides.limit ?? currentLimit})`)
    query.set("page", `PAGE(${overrides.page ?? currentPage})`)
    return `?${query.toString()}`
  }

  return (
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto max-w-5xl">
        <TableRefreshProvider
          pending={rowsQuery.isFetching}
          refresh={() => queryClient.invalidateQueries({ queryKey: ["chunk-rows", listQueryId] })}
        >
        <h1 className="mb-4 text-xl sm:text-2xl font-bold text-admin-text">{shownTitle}</h1>
        {/* Dimmed and locked while the list reloads (see table-refresh.tsx). */}
        <RefreshOverlay>
        {tabField && tabValues?.length ? (
          <EnumTabs field={tabField} values={tabValues} active={filters[tabField]} />
        ) : null}
        <MainTable
          backendId={backendId}
          alias={listAlias}
          columns={columns}
          rows={rows}
          ownColumns={filterColumns}
          distinctQueryId={distinctQueryId}
          promote={promote}
          feeUpdate={isOwner ? feeUpdate : undefined}
          printDocuments={isOwner && printDocuments ? { sourceQueryId: listQueryId, userId: user.id } : undefined}
          combined={combined && { ...combined, formHidden: isOwner ? [] : (combined.ownerOnly ?? []) }}
          assignees={isOwner && ownerRequestName ? assignees : undefined}
        />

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
