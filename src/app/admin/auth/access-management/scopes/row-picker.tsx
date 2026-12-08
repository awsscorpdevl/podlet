"use client"

import { useState } from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight, ListChecks, Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { FULL_SCREEN_ON_PHONE } from "@/components/mobile-dialog"

// Picks several rows of a root table in a dialog: the table with all its
// columns, a search (runs on the Search button or Enter - not while typing)
// over every column, pages of 20, and a tick per row. Picked rows show as
// removable chips under the button. Rows come from /api/rbac/scopes/rows,
// one page at a time, so a big table stays fast.

export interface PickedRow {
  id: string
  label: string | null
}

interface RowsPage {
  columns: string[]
  rows: { id: string; label: string | null; values: Record<string, unknown> }[]
  total: number
  page: number
  limit: number
}

const PAGE_SIZE = 20

const inputClass =
  "rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "-"
  if (typeof value === "object") return JSON.stringify(value)
  return String(value)
}

export function RowPicker({
  rootTable,
  value,
  onChange,
}: {
  rootTable: string
  value: PickedRow[]
  onChange: (next: PickedRow[]) => void
}) {
  const [open, setOpen] = useState(false)
  // What's typed vs. what was searched - only the Search button applies it.
  const [searchInput, setSearchInput] = useState("")
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)

  const { data, error, isFetching } = useQuery({
    queryKey: ["rbac-root-rows", rootTable, search, page],
    queryFn: async (): Promise<RowsPage> => {
      const params = new URLSearchParams({ rootTable, page: String(page), limit: String(PAGE_SIZE) })
      if (search) params.set("search", search)
      const res = await fetch(`/api/rbac/scopes/rows?${params}`, { cache: "no-store" })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`)
      return body
    },
    enabled: open,
    placeholderData: keepPreviousData,
  })

  const pickedIds = new Set(value.map((row) => row.id))
  const toggle = (row: PickedRow) =>
    onChange(pickedIds.has(row.id) ? value.filter((r) => r.id !== row.id) : [...value, { id: row.id, label: row.label }])
  const lastPage = Math.max(Math.ceil((data?.total ?? 0) / PAGE_SIZE), 1)
  const pageRows = data?.rows ?? []
  const allOnPagePicked = pageRows.length > 0 && pageRows.every((row) => pickedIds.has(row.id))
  const togglePage = () =>
    onChange(
      allOnPagePicked
        ? value.filter((r) => !pageRows.some((row) => row.id === r.id))
        : [...value, ...pageRows.filter((row) => !pickedIds.has(row.id)).map((row) => ({ id: row.id, label: row.label }))]
    )

  return (
    <div className="flex flex-col gap-2">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger render={<Button type="button" variant="outline" size="sm" className="self-start" />}>
          <ListChecks aria-hidden className="size-3.5" />
          {value.length ? `${value.length} ${rootTable} row${value.length === 1 ? "" : "s"} picked - change` : `Pick ${rootTable} rows…`}
        </DialogTrigger>

        {/* Fixed size: only the table body scrolls. */}
        <DialogContent className={`flex h-[80vh] flex-col overflow-hidden sm:max-w-5xl ${FULL_SCREEN_ON_PHONE}`}>
          <DialogHeader className="shrink-0">
            <DialogTitle>
              Pick <span className="font-mono">{rootTable}</span> rows
            </DialogTitle>
          </DialogHeader>

          <form
            className="flex shrink-0 gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              setSearch(searchInput.trim())
              setPage(1)
            }}
          >
            <input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search any column…"
              aria-label={`Search ${rootTable} rows`}
              className={`${inputClass} min-w-0 flex-1`}
            />
            <Button type="submit" size="sm" variant="outline">
              <Search aria-hidden className="size-3.5" />
              Search
            </Button>
            {search && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setSearchInput("")
                  setSearch("")
                  setPage(1)
                }}
              >
                Clear
              </Button>
            )}
          </form>

          <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-admin-border">
            {/* Phones: one card per row (tap to tick); the table from "sm" up. */}
            <ul className={`divide-y divide-admin-border sm:hidden ${isFetching ? "opacity-60" : ""}`}>
              {error ? (
                <li className="px-3 py-6 text-center text-sm text-destructive">{error.message}</li>
              ) : !data ? (
                <li className="px-3 py-6 text-center text-sm text-admin-muted">Loading…</li>
              ) : data.rows.length === 0 ? (
                <li className="px-3 py-6 text-center text-sm text-admin-muted">
                  {search ? `No ${rootTable} rows match "${search}".` : `No rows in ${rootTable}.`}
                </li>
              ) : (
                data.rows.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() => toggle(row)}
                      className={`flex w-full items-start gap-3 px-3 py-2.5 text-left ${pickedIds.has(row.id) ? "bg-admin-primary-soft" : ""}`}
                    >
                      <input
                        type="checkbox"
                        readOnly
                        tabIndex={-1}
                        checked={pickedIds.has(row.id)}
                        aria-label={`Pick ${row.id}`}
                        className="mt-0.5 size-4 shrink-0"
                      />
                      <span className="grid min-w-0 flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                        {data.columns.map((column) => (
                          <span key={column} className="contents">
                            <span className="font-mono text-admin-muted">{column}</span>
                            <span className="truncate text-admin-text">{formatValue(row.values[column])}</span>
                          </span>
                        ))}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
            <table className={`hidden w-full text-left text-xs sm:table ${isFetching ? "opacity-60" : ""}`}>
              <thead className="sticky top-0 bg-admin-surface-soft text-admin-muted">
                <tr>
                  <th className="w-8 px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label="Pick every row on this page"
                      checked={allOnPagePicked}
                      disabled={pageRows.length === 0}
                      onChange={togglePage}
                    />
                  </th>
                  {(data?.columns ?? []).map((column) => (
                    <th key={column} className="px-3 py-2 font-mono font-medium whitespace-nowrap">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {error ? (
                  <MessageRow colSpan={(data?.columns.length ?? 0) + 1} className="text-destructive">
                    {error.message}
                  </MessageRow>
                ) : !data ? (
                  <MessageRow colSpan={1}>Loading…</MessageRow>
                ) : data.rows.length === 0 ? (
                  <MessageRow colSpan={data.columns.length + 1}>
                    {search ? `No ${rootTable} rows match "${search}".` : `No rows in ${rootTable}.`}
                  </MessageRow>
                ) : (
                  data.rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => toggle(row)}
                      className={`cursor-pointer border-t border-admin-border hover:bg-admin-surface-soft ${
                        pickedIds.has(row.id) ? "bg-admin-primary-soft" : ""
                      }`}
                    >
                      <td className="px-3 py-1.5">
                        <input
                          type="checkbox"
                          aria-label={`Pick ${row.id}`}
                          checked={pickedIds.has(row.id)}
                          onChange={() => toggle(row)}
                          onClick={(event) => event.stopPropagation()}
                        />
                      </td>
                      {data.columns.map((column) => (
                        <td key={column} className="px-3 py-1.5 whitespace-nowrap text-admin-text">
                          {formatValue(row.values[column])}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-xs text-admin-muted">
            <span>
              {data ? `${data.total} row${data.total === 1 ? "" : "s"}${search ? ` match "${search}"` : ""}` : ""} ·{" "}
              {value.length} picked
            </span>
            <div className="flex items-center gap-1.5">
              <Button type="button" variant="outline" size="sm" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                <ChevronLeft aria-hidden className="size-3.5" />
              </Button>
              <span>
                Page {page} of {lastPage}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Next page"
                disabled={page >= lastPage}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight aria-hidden className="size-3.5" />
              </Button>
            </div>
          </div>

          <DialogFooter className="shrink-0">
            <Button type="button" onClick={() => setOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((row) => (
            <span
              key={row.id}
              className="inline-flex items-center gap-1 rounded border border-admin-border bg-admin-surface-soft px-1.5 py-0.5 text-xs text-admin-text"
            >
              <span className="font-mono">{row.id}</span>
              {row.label && <span className="text-admin-muted">{row.label}</span>}
              <button type="button" aria-label={`Unpick ${row.id}`} onClick={() => toggle(row)}>
                <X aria-hidden className="size-3 text-admin-muted hover:text-destructive" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function MessageRow({
  children,
  colSpan,
  className = "text-admin-muted",
}: {
  children: React.ReactNode
  colSpan: number
  className?: string
}) {
  return (
    <tr>
      <td colSpan={Math.max(colSpan, 1)} className={`px-3 py-6 text-center text-sm ${className}`}>
        {children}
      </td>
    </tr>
  )
}
