"use client"

import { Fragment, useEffect, useMemo, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronDown, ChevronRight, Loader2, Search as SearchIcon, X } from "lucide-react"
import { buildFieldDataTypes, fetchChunkMetadata, qualifyField } from "./chunk-metadata"
import { formatCellValue } from "@/lib/format-cell-value"
import { buildClientConditions } from "./client-conditions"
import { EmbeddedColumnHeader } from "./embedded-column-header"
import { CreateRecordDialog } from "./create-record-dialog"
import { UpdateRecordDialog } from "./update-record-dialog"
import { Switch } from "@/components/ui/switch"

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
  // A caller-forced condition (e.g. the per-role-assignment permissions
  // page scoping this down to one role assignment's own table-access
  // rows) - always
  // AND'd in alongside whatever the user's own search/filter state
  // produces, never replaced by it. Undefined for the table's normal,
  // unscoped use (the main table-access/role-assignment page itself).
  fixedClientCondition?: string
}

// Direct values, not DSL strings - "sort"/"filters" are already
// structured local state, so this just stops serializing them into
// "SORT(...)"/"FILTER(...)" text before sending.
//
// "page" is the request body's own literal OFFSET now, not a 1-based
// page number the backend multiplies by limit itself (permission-
// guard.ts's "page" is just a plain "INTEGER"+"client" passthrough - no
// special page-to-offset math happens there anymore) - "opts.page" here
// is still this component's own 1-based page state, so it's converted
// right before sending.
async function fetchRows(backendId: string, opts: RowsQueryOptions): Promise<RowsPage> {
  const userConditions = buildClientConditions(opts.filters, opts.search, opts.columns)
  const clientConditions = [opts.fixedClientCondition, userConditions].filter(Boolean).join(" AND ") || undefined
  const res = await fetch(`/api/dynamic-api/${backendId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      requestName: "get",
      userId: "demo-user",
      ...(clientConditions ? { clientConditions } : {}),
      ...(opts.sort ? { sortBy: [{ field: opts.sort.field, direction: opts.sort.direction }] } : {}),
      limit: opts.limit,
      page: (opts.page - 1) * opts.limit,
    }),
  })
  const body = await res.json()
  if (!res.ok) {
    throw new Error(body?.error ?? "Request failed")
  }
  // Shaped by the route (the query's own outputType) - see output-shaper.ts.
  return body as RowsPage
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
  fixedClientCondition,
  createInitialValues,
  renderCreateDialog,
  renderUpdateDialog,
  inlineEditable,
  renderRowExpansion,
}: {
  backendId: string
  referenceField?: string
  selection?: EmbeddedTableSelection
  fixedClientCondition?: string
  // Passed straight through to CreateRecordDialog's own "initialValues" -
  // this table's own scoping condition (above) only ever restricts what
  // it READS, it says nothing about what a new row's own Create dialog
  // should pre-fill, so a caller that scopes "fixedClientCondition" to
  // one parent row's id almost always wants this set to that same id too
  // (see table-access-field-access-dialog.tsx's own two nested tables).
  createInitialValues?: Record<string, string>
  // Overrides the default trailing CreateRecordDialog entirely, same
  // "swap the whole dialog" shape as renderUpdateDialog below - for when
  // a plain per-column form isn't enough (e.g. PermissionCondition's own
  // "filterValue" only makes sense picked from the TARGET table/field's
  // real distinct values, not typed blind - see
  // CreatePermissionConditionDialog).
  renderCreateDialog?: (onCreated: () => void) => React.ReactNode
  // Overrides the default trailing-column UpdateRecordDialog per row
  // (e.g. the per-role-assignment permissions page's own table-access
  // list swaps in a "Field Access" drill-down button instead, since its
  // own editable fields are now inline - see "inlineEditable" below).
  // The trailing column itself only appears when this is given, or when
  // "inlineEditable" is false (the normal, unscoped page use).
  renderUpdateDialog?: (row: Record<string, unknown>, onUpdated: () => void) => React.ReactNode
  // Renders a boolean column this user can update as a Switch right in
  // the cell, saving on toggle, instead of plain text - for a list
  // whose only editable fields are booleans (table-access's own
  // canCreate/canDelete, field-access's own canRead/canWrite), this
  // replaces the need for an Edit dialog entirely. A column that isn't
  // boolean, or that this user can't update, still renders as plain
  // text regardless.
  inlineEditable?: boolean
  // Branches each row into its own collapsible sub-section (e.g. the
  // field-access dialog's own per-field PermissionCondition list) -
  // each row expands/collapses independently (not a single shared
  // selection across the whole table), rendered as its own <tr> right
  // below that row when expanded. Takes the row and its own resolved
  // primary-key id (same one inline editing already needs), since a
  // nested list almost always wants to scope itself by that id.
  renderRowExpansion?: (row: Record<string, unknown>, rowId: string) => React.ReactNode
}) {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState("")
  const [searchInput, setSearchInput] = useState("")
  const [sort, setSort] = useState<{ field: string; direction: "asc" | "desc" } | null>(null)
  const [filters, setFilters] = useState<Record<string, string[]>>({})
  const [limit, setLimit] = useState(10)
  const [page, setPage] = useState(1)
  const [checkedValues, setCheckedValues] = useState<Set<string>>(() => new Set(selection?.initialSelectedValues ?? []))
  // Cells ("rowId:bareColumn") whose inline toggle request is still in
  // flight - shows a spinner over that one Switch and disables it,
  // rather than leaving a toggle silently unresponsive (or double-
  // sendable) until refetchRows's own invalidation comes back.
  const [pendingCells, setPendingCells] = useState<Set<string>>(new Set())
  // Which rows' own "renderRowExpansion" branch is currently open -
  // keyed by that row's resolved primary-key id, independent per row (no
  // single shared "selected row" the way a radio-style selection would
  // be).
  const [expandedRowIds, setExpandedRowIds] = useState<Set<string>>(new Set())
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
    queryKey: ["embedded-table-rows", backendId, search, sort, filters, limit, page, fixedClientCondition],
    queryFn: () =>
      fetchRows(backendId, { search, sort, filters, limit, page, columns: knownColumnsRef.current, fixedClientCondition }),
  })

  const rows = data?.rows ?? []
  const columns = useMemo(() => (data && data.rows.length > 0 ? Object.keys(data.rows[0]) : []), [data])
  // What actually gets its own <th>/<td> - a column flagged
  // "ignoreInRead" (e.g. a primary key only needed internally, for
  // building an update request or scoping a nested table) still comes
  // back in every row (that's "columns" above, used for search scope
  // and the internal rowId/bareColumn lookups below), it's just not
  // rendered as a visible column.
  // "columns" are bare column names (the rows' own keys); sort/filter/
  // search state and requests use the "alias.column" form (qualifyField).
  const renderedColumns = useMemo(
    () => columns.filter((column) => !metadata?.columns.find((c) => c.column === column)?.ignoreInRead),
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
  const primaryKeyColumn = metadata?.columns.find((c) => c.keyType === "primary")
  const showActionColumn = Boolean(renderUpdateDialog) || Boolean(renderRowExpansion) || !inlineEditable

  function refetchRows() {
    return queryClient.invalidateQueries({ queryKey: ["embedded-table-rows", backendId] })
  }

  function toggleRowExpansion(rowId: string) {
    setExpandedRowIds((prev) => {
      const next = new Set(prev)
      if (next.has(rowId)) {
        next.delete(rowId)
      } else {
        next.add(rowId)
      }
      return next
    })
  }

  // Whether this user can update "bareColumn" (the plain, un-prefixed
  // name - "permissions.fields" is keyed that way, not "alias.column"),
  // per getPermissionSummary's own resolveFieldCapability.
  function canUpdateColumn(bareColumn: string): boolean {
    return metadata?.permissions?.fields.find((f) => f.field === bareColumn)?.canUpdate ?? false
  }

  // Single-field PATCH-style update, bypassing UpdateRecordDialog's own
  // dialog/form state entirely - same "update" requestName and body
  // shape (id + the one changed field, as a "true"/"false" string, same
  // convention CreateRecordDialog/UpdateRecordDialog's own Switch
  // already uses) as a dialog submit would send, just fired straight
  // from the toggle.
  async function updateInlineField(rowId: string, bareColumn: string, checked: boolean) {
    const cellKey = `${rowId}:${bareColumn}`
    setPendingCells((prev) => new Set(prev).add(cellKey))
    try {
      await fetch(`/api/dynamic-api/${backendId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestName: "update",
          userId: "demo-user",
          id: rowId,
          [bareColumn]: checked ? "true" : "false",
        }),
      })
      await refetchRows()
    } finally {
      setPendingCells((prev) => {
        const next = new Set(prev)
        next.delete(cellKey)
        return next
      })
    }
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
      <div className="flex shrink-0 items-center justify-between gap-2">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            setSearch(searchInput.trim())
            setPage(1)
          }}
          className="flex items-center gap-1.5"
        >
          <div className="relative">
            <input
              type="text"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search all fields…"
              className="w-56 rounded-lg border border-admin-border bg-admin-surface py-1 pr-7 pl-2.5 text-sm text-admin-text placeholder:text-admin-muted focus:outline-none focus:ring-2 focus:ring-admin-primary"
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
        {renderCreateDialog ? (
          renderCreateDialog(refetchRows)
        ) : (
          <CreateRecordDialog backendId={backendId} onCreated={refetchRows} initialValues={createInitialValues} />
        )}
      </div>

      <div className="min-h-70 flex-1 overflow-auto rounded-xl border border-admin-border bg-admin-surface">
        <table className="w-full text-left text-sm">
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
              {showActionColumn && columns.length > 0 && <th className="w-px px-3 py-2" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const rowValue = referenceKey ? String(row[referenceKey] ?? "") : ""
              const checked = checkedValues.has(rowValue)
              const rowId = primaryKeyColumn ? String(row[primaryKeyColumn.column] ?? "") : ""
              const expanded = Boolean(renderRowExpansion) && rowId !== "" && expandedRowIds.has(rowId)
              const totalColumns = (selection ? 1 : 0) + renderedColumns.length + (showActionColumn ? 1 : 0)
              return (
                <Fragment key={index}>
                <tr className="border-t border-admin-border">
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
                  {renderedColumns.map((column) => {
                    const bareColumn = metadata?.columns.find((c) => c.column === column)?.column
                    const editable = Boolean(
                      inlineEditable && bareColumn && rowId && fieldDataTypes[column] === "boolean" && canUpdateColumn(bareColumn)
                    )
                    const pending = editable && pendingCells.has(`${rowId}:${bareColumn}`)
                    return (
                      <td
                        key={column}
                        onClick={() => !editable && selection && rowValue && toggleRow(rowValue)}
                        className={`whitespace-nowrap px-3 py-2 text-admin-text ${selection && !editable ? "cursor-pointer" : ""}`}
                      >
                        {editable && bareColumn ? (
                          <span className="relative inline-flex items-center">
                            <Switch
                              checked={Boolean(row[column])}
                              disabled={pending}
                              onCheckedChange={(nextChecked) => updateInlineField(rowId, bareColumn, nextChecked)}
                            />
                            {pending && (
                              <span className="absolute inset-0 flex items-center justify-center rounded-full bg-admin-surface/70">
                                <Loader2 aria-hidden className="size-3 animate-spin text-admin-muted" />
                              </span>
                            )}
                          </span>
                        ) : (
                          formatCellValue(fieldDataTypes[column], row[column])
                        )}
                      </td>
                    )
                  })}
                  {showActionColumn && columns.length > 0 && (
                    <td className="whitespace-nowrap px-3 py-2">
                      {renderRowExpansion ? (
                        <button
                          type="button"
                          disabled={!rowId}
                          onClick={() => toggleRowExpansion(rowId)}
                          className="inline-flex items-center gap-1 rounded-lg border border-admin-border px-2.5 py-1 text-sm text-admin-text hover:bg-admin-surface-soft disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {expanded ? (
                            <ChevronDown aria-hidden className="size-3.5" />
                          ) : (
                            <ChevronRight aria-hidden className="size-3.5" />
                          )}
                        </button>
                      ) : renderUpdateDialog ? (
                        renderUpdateDialog(row, refetchRows)
                      ) : (
                        <UpdateRecordDialog backendId={backendId} row={row} onUpdated={refetchRows} />
                      )}
                    </td>
                  )}
                </tr>
                {expanded && renderRowExpansion && (
                  <tr className="border-t border-admin-border bg-admin-surface-soft">
                    <td colSpan={totalColumns} className="px-3 py-3">
                      {renderRowExpansion(row, rowId)}
                    </td>
                  </tr>
                )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
        {isPending && <p className="px-3 py-6 text-center text-admin-muted">Loading…</p>}
        {Boolean(error) && <p className="px-3 py-6 text-center text-destructive">Failed to load.</p>}
        {!isPending && !error && rows.length === 0 && <p className="px-3 py-6 text-center text-admin-muted">No rows.</p>}
      </div>

      <div className="flex shrink-0 items-center justify-between text-sm">
        <div className="flex items-center gap-2 text-admin-muted">
          <span>Rows per page:</span>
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
            {"← Previous"}
          </button>
          <span className="text-admin-muted">
            Page {page} of {totalPages} ({totalCount} total)
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded px-2 py-1 text-admin-text hover:bg-admin-surface-soft disabled:opacity-40"
          >
            {"Next →"}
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
