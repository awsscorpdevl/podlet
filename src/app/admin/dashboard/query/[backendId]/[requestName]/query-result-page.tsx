"use client"

import { useState } from "react"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CreateRecordDialog } from "../../../table/[backendId]/create-record-dialog"

// Posts { requestName, page, limit } to the dynamic API and shows the
// { rows, total } it returns as a table - columns are whatever keys the
// rows have, so it works for joined queries too. A refusal (no group role,
// no permission on a joined table) is shown as the API's own message.

const PAGE_SIZE_OPTIONS = [10, 25, 50]

interface Result {
  rows: Record<string, unknown>[]
  total: number
}

async function runQuery(backendId: string, requestName: string, page: number, limit: number): Promise<Result> {
  const res = await fetch(`/api/dynamic-api/${encodeURIComponent(backendId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // "page" is the row offset (the chunk's "_offset" variable).
    body: JSON.stringify({ requestName, page: (page - 1) * limit, limit }),
  })
  const body = await res.json()
  if (!res.ok) {
    throw new Error(body?.error ?? `Request failed (${res.status})`)
  }
  if (!Array.isArray(body?.rows)) {
    throw new Error(`"${requestName}" didn't return { rows, total } - this page only shows get-style requests.`)
  }
  return { rows: body.rows, total: Number(body.total ?? body.rows.length) }
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "-"
  if (typeof value === "object") return JSON.stringify(value)
  return String(value)
}

export function QueryResultPage({ backendId, requestName }: { backendId: string; requestName: string }) {
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(10)
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["query-result", backendId, requestName, page, limit],
    queryFn: () => runQuery(backendId, requestName, page, limit),
    placeholderData: keepPreviousData,
    retry: false,
  })

  const columns = data?.rows[0] ? Object.keys(data.rows[0]) : []
  const total = data?.total ?? 0
  const lastPage = Math.max(Math.ceil(total / limit), 1)

  return (
    <div className="min-h-svh bg-admin-bg p-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold text-admin-text">
              <span className="font-mono">{backendId}</span> / <span className="font-mono">{requestName}</span>
            </h1>
            <p className="text-sm text-admin-muted">
              Temporary page. Shows exactly what this request returns for you - the rows your group role may see, or why
              it was refused.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw aria-hidden className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} />
              Run again
            </Button>
            {/* The chunk's own "create" (e.g. a new student-class row), the same
                dialog as the table page's - hidden when the user can't create.
                The list re-runs afterwards so the new row shows up. */}
            <CreateRecordDialog backendId={backendId} onCreated={() => refetch()} />
          </div>
        </div>

        {error ? (
          <div className="rounded-xl border border-destructive/40 bg-admin-surface px-4 py-6 text-sm">
            <p className="font-medium text-destructive">Refused</p>
            <p className="mt-1 text-admin-text">{error.message}</p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-admin-border bg-admin-surface">
            <table className={`w-full text-left text-sm ${isFetching ? "opacity-60" : ""}`}>
              {columns.length > 0 && (
                <thead className="bg-admin-surface-soft text-xs text-admin-muted">
                  <tr>
                    {columns.map((column) => (
                      <th key={column} className="whitespace-nowrap px-3 py-2 font-medium">
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {!data ? (
                  <tr>
                    <td className="px-4 py-8 text-center text-admin-muted">Loading…</td>
                  </tr>
                ) : data.rows.length === 0 ? (
                  <tr>
                    <td className="px-4 py-8 text-center text-admin-muted">
                      No rows. If the table has data, your role may have no row rule allowing it to read any.
                    </td>
                  </tr>
                ) : (
                  data.rows.map((row, index) => (
                    <tr key={index} className="border-t border-admin-border">
                      {columns.map((column) => (
                        <td key={column} className="whitespace-nowrap px-3 py-1.5 text-admin-text">
                          {formatValue(row[column])}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {!error && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-admin-muted">
            <label className="flex items-center gap-2">
              Rows per page
              <select
                value={limit}
                onChange={(event) => {
                  setLimit(Number(event.target.value))
                  setPage(1)
                }}
                className="rounded border border-admin-border bg-admin-surface px-2 py-1 text-sm text-admin-text"
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2">
              <span>{total} total</span>
              <Button variant="outline" size="sm" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                <ChevronLeft aria-hidden className="size-3.5" />
              </Button>
              <span>
                Page {page} of {lastPage}
              </span>
              <Button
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
        )}
      </div>
    </div>
  )
}
