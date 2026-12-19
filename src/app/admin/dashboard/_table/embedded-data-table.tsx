"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Search as SearchIcon, X } from "lucide-react"
import { buildFieldDataTypes, fetchChunkMetadata, orderColumns, qualifyField } from "./chunk-metadata"
import { formatCellValue } from "@/lib/format-cell-value"
import { buildClientConditions } from "./client-conditions"
import { callQuery } from "@/lib/query/client"
import { EmbeddedColumnHeader } from "./embedded-column-header"
import { CreateRecordDialog } from "./create-record-dialog"
import { UpdateRecordDialog } from "./update-record-dialog"

const PAGE_SIZE_OPTIONS = [5, 10, 25, 50]

interface RowsPage {
  rows: Record<string, unknown>[]
  total: number
}

interface RowsQueryOptions {
  search: string
  sort: { field: string; direction: "asc" | "desc" } | null
  filters: Record<string, string[]>
  limit: number
  page: number
  // The columns currently known (from the last successful fetch) -
  // search has no permission data of its own to scope "every readable
  // field" against, so it reuses whatever columns actually came back,
  // which are already exactly the readable ones (SELECT only returns
  // permittedFields). Empty on the very first fetch - search is simply
  // skipped until at least one row (and its columns) is known.
  columns: string[]
}

// "<table>.get" - "opts.page" is this component's 1-based page, sent as a
// row offset.
async function fetchRows(backendId: string, opts: RowsQueryOptions): Promise<RowsPage> {
  const filter = buildClientConditions(opts.filters, opts.search, opts.columns)
  return callQuery<RowsPage>(`${backendId}.get`, {
    ...(filter ? { filter } : {}),
    ...(opts.sort ? { sort: [{ field: opts.sort.field, direction: opts.sort.direction }] } : {}),
    limit: opts.limit,
    offset: (opts.page - 1) * opts.limit,
  })
}

// Grouped together since they only ever make sense as a set: "mode"
// decides whether checking a row replaces the current selection
// (single, radio-like) or just toggles that one (multiple), and
// onSelect always gets the full array either way - a single-select
// caller just reads values[0]. Kept as one object (not three loose
// props) so a future multi-input field can adopt this table by only
// changing "mode", not by threading new props through everywhere this
// is already used.
export interface EmbeddedTableSelection {
  mode: "single" | "multiple"
  onSelect: (values: string[]) => void
  onCancel: () => void
  // Whatever the field already holds when this picker is opened - a
  // fresh EmbeddedDataTable instance (Dialog unmounts its content on
  // close) otherwise has no way to know a value was picked last time,
  // so re-opening always looked like the previous selection was lost.
  initialSelectedValues?: string[]
}

// The FK picker's "second window" onto another chunk isn't a bare row
// list - it's the same sort/filter/search/pagination/create experience
// as the main table page (page.tsx), just local-state-driven instead
// of URL-driven, since this lives inside a dialog rather than a page.
// Doubles as the main table's own future embedded view, and (via
// "selection"/referenceField) as a foreign-key picker's table - if the
// row you're looking for isn't there yet, "Create" is right here too,
// no need to close this and go somewhere else.
export function EmbeddedDataTable({
  backendId,
  referenceField,
  selection,
}: {
  backendId: string
  referenceField?: string
  selection?: EmbeddedTableSelection
}) {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState("")
  const [searchInput, setSearchInput] = useState("")
  const [sort, setSort] = useState<{ field: string; direction: "asc" | "desc" } | null>(null)
  const [filters, setFilters] = useState<Record<string, string[]>>({})
  const [limit, setLimit] = useState(10)
  const [page, setPage] = useState(1)
  const [checkedValues, setCheckedValues] = useState<Set<string>>(() => new Set(selection?.initialSelectedValues ?? []))
  // Last known non-empty column list - fetchRows needs this to scope a
  // search across every readable field (see buildClientConditions's own
  // comment), but the columns a fetch will return aren't known until
  // AFTER it resolves, so this lags by one successful fetch rather than
  // being available on the very first one. A ref (not state), kept in
  // sync by the effect below - it's only ever read inside a queryFn
  // closure, never rendered directly, so updating it doesn't need to
  // trigger a re-render the way setState would.
  const knownColumnsRef = useRef<string[]>([])

  const { data: metadata } = useQuery({
    queryKey: ["chunk-meta", backendId],
    queryFn: () => fetchChunkMetadata(backendId),
  })

  const {
    data,
    isPending,
    error,
  } = useQuery({
    queryKey: ["embedded-table-rows", backendId, search, sort, filters, limit, page],
    queryFn: () => fetchRows(backendId, { search, sort, filters, limit, page, columns: knownColumnsRef.current }),
  })

  const rows = data?.rows ?? []
  // Bare column names (the row's own keys) - sort/filter/search state and
  // requests use the "alias.column" form instead (qualifyField).
  const columns = useMemo(() => (data && data.rows.length > 0 ? Object.keys(data.rows[0]) : []), [data])
  // What actually gets its own <th>/<td> - a column flagged
  // "ignoreInRead" (e.g. a primary key only needed internally) still
  // comes back in every row (that's "columns" above, used for search
  // scope), it's just not rendered as a visible column.
  const renderedColumns = useMemo(
    () =>
      orderColumns(
        columns.filter((column) => !metadata?.columns.find((c) => c.column === column)?.ignoreInRead),
        (column) => column
      ),
    [columns, metadata]
  )
  const fieldDataTypes = buildFieldDataTypes(metadata)

  useEffect(() => {
    if (columns.length > 0 && metadata) {
      knownColumnsRef.current = columns.map((column) => qualifyField(metadata.alias, column))
    }
  }, [columns, metadata])

  const totalCount = data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(totalCount / limit))
  const referenceKey = referenceField ?? ""

  function refetchRows() {
    queryClient.invalidateQueries({ queryKey: ["embedded-table-rows", backendId] })
  }

  function toggleRow(value: string) {
    setCheckedValues((prev) => {
      if (selection?.mode === "single") {
        return prev.has(value) ? new Set() : new Set([value])
      }
      const next = new Set(prev)
      if (next.has(value)) {
        next.delete(value)
      } else {
        next.add(value)
      }
      return next
    })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            setSearch(searchInput.trim())
            setPage(1)
          }}
          className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-none"
        >
          <div className="relative min-w-0 flex-1 sm:flex-none">
            <input
              type="text"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search all fields…"
              className="w-full rounded-lg border sm:w-56 border-admin-border bg-admin-surface py-1 pr-7 pl-2.5 text-sm text-admin-text placeholder:text-admin-muted focus:outline-none focus:ring-2 focus:ring-admin-primary"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("")
                  setSearch("")
                  setPage(1)
                }}
                aria-label="Clear search"
                className="absolute inset-y-0 right-1.5 flex items-center text-admin-muted hover:text-admin-text"
              >
                <X aria-hidden className="size-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-lg border border-admin-border px-2.5 py-1 text-sm text-admin-text hover:bg-admin-surface-soft"
          >
            <SearchIcon aria-hidden className="size-3.5" />
            Search
          </button>
        </form>
        <CreateRecordDialog backendId={backendId} onCreated={refetchRows} />
      </div>

      <div className="min-h-70 flex-1 overflow-auto rounded-xl border border-admin-border bg-admin-surface">
        {/* Phones: one card per row (tap to pick); the table from "sm" up. */}
        <ul className="divide-y divide-admin-border sm:hidden">
          {rows.map((row, index) => {
            const rowValue = referenceKey ? String(row[referenceKey] ?? "") : ""
            const checked = checkedValues.has(rowValue)
            return (
              <li key={index} className={checked ? "bg-admin-primary-soft" : ""}>
                <div className="flex items-start gap-3 px-3 py-2.5">
                  {selection && (
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!rowValue}
                      onChange={() => toggleRow(rowValue)}
                      aria-label="Pick this row"
                      className="mt-1 size-4 shrink-0 accent-admin-primary"
                    />
                  )}
                  <button
                    type="button"
                    disabled={!selection || !rowValue}
                    onClick={() => selection && rowValue && toggleRow(rowValue)}
                    className="grid min-w-0 flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-left text-sm"
                  >
                    {renderedColumns.map((column) => (
                      <span key={column} className="contents">
                        <span className="text-xs text-admin-muted">{column}</span>
                        <span className="truncate text-admin-text">{formatCellValue(fieldDataTypes[column], row[column], column)}</span>
                      </span>
                    ))}
                  </button>
                  {columns.length > 0 && (
                    <div className="shrink-0">
                      <UpdateRecordDialog backendId={backendId} row={row} onUpdated={refetchRows} />
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
        <table className="hidden w-full text-left text-sm sm:table">
          <thead className="bg-admin-surface-soft text-admin-muted">
            <tr>
              {selection && <th className="w-8 px-3 py-2" />}
              {renderedColumns.map((column) => {
                const field = qualifyField(metadata?.alias, column)
                return (
                  <th key={column} className="whitespace-nowrap px-3 py-2 font-medium">
                    <EmbeddedColumnHeader
                      backendId={backendId}
                      field={field}
                      label={column}
                      activeSort={sort?.field === field ? sort.direction : null}
                      activeFilterValues={filters[field] ?? []}
                      onSort={(direction) => {
                        setSort({ field, direction })
                        setPage(1)
                      }}
                      onApplyFilter={(values) => {
                        setFilters((prev) => {
                          const next = { ...prev }
                          if (values.length > 0) {
                            next[field] = values
                          } else {
                            delete next[field]
                          }
                          return next
                        })
                        setPage(1)
                      }}
                    />
                  </th>
                )
              })}
              {columns.length > 0 && <th className="w-px px-3 py-2" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const rowValue = referenceKey ? String(row[referenceKey] ?? "") : ""
              const checked = checkedValues.has(rowValue)
              return (
                <tr key={index} className="border-t border-admin-border">
                  {selection && (
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!rowValue}
                        onChange={() => toggleRow(rowValue)}
                        className="size-4 accent-admin-primary"
                      />
                    </td>
                  )}
                  {renderedColumns.map((column) => (
                    <td
                      key={column}
                      onClick={() => selection && rowValue && toggleRow(rowValue)}
                      className={`whitespace-nowrap px-3 py-2 text-admin-text ${selection ? "cursor-pointer" : ""}`}
                    >
                      {formatCellValue(fieldDataTypes[column], row[column], column)}
                    </td>
                  ))}
                  {columns.length > 0 && (
                    <td className="whitespace-nowrap px-3 py-2">
                      <UpdateRecordDialog backendId={backendId} row={row} onUpdated={refetchRows} />
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
        {isPending && <p className="px-3 py-6 text-center text-admin-muted">Loading…</p>}
        {Boolean(error) && <p className="px-3 py-6 text-center text-destructive">Failed to load.</p>}
        {!isPending && !error && rows.length === 0 && <p className="px-3 py-6 text-center text-admin-muted">No rows.</p>}
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex items-center gap-1 text-admin-muted sm:gap-2">
          <span className="hidden sm:inline">Rows per page:</span>
          <span className="sm:hidden">Rows:</span>
          {PAGE_SIZE_OPTIONS.map((size) => (
            <button
              key={size}
              type="button"
              onClick={() => {
                setLimit(size)
                setPage(1)
              }}
              className={`rounded px-2 py-1 ${size === limit ? "bg-admin-primary-soft text-admin-primary-strong" : "hover:text-admin-text"}`}
            >
              {size}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded px-2 py-1 text-admin-text hover:bg-admin-surface-soft disabled:opacity-40"
          >
            <span aria-hidden>←</span> <span className="hidden sm:inline">Previous</span>
          </button>
          <span className="text-admin-muted">
            {page}/{totalPages}
            <span className="hidden sm:inline"> ({totalCount} total)</span>
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded px-2 py-1 text-admin-text hover:bg-admin-surface-soft disabled:opacity-40"
          >
            <span className="hidden sm:inline">Next</span> <span aria-hidden>→</span>
          </button>
        </div>
      </div>

      {selection && (
        <div className="flex shrink-0 items-center justify-between border-t border-admin-border pt-3">
          <span className="text-sm text-admin-muted">
            {checkedValues.size === 0
              ? "Nothing selected"
              : `${checkedValues.size} selected`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={selection.onCancel}
              className="rounded-lg border border-admin-border px-3 py-1.5 text-sm text-admin-text hover:bg-admin-surface-soft"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={checkedValues.size === 0}
              onClick={() => selection.onSelect(Array.from(checkedValues))}
              className="rounded-lg bg-admin-primary px-3 py-1.5 text-sm font-medium text-admin-on-primary hover:bg-admin-primary-strong disabled:opacity-40"
            >
              Select
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
