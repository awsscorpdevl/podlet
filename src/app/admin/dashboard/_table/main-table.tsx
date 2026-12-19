"use client"

import { useState } from "react"
import { useTableRefresh } from "./table-refresh"
import { useQuery } from "@tanstack/react-query"
import { buildFieldDataTypes, fetchChunkMetadata, qualifyField } from "./chunk-metadata"
import { formatCellValue, isImageColumn } from "@/lib/format-cell-value"
import { RowAvatar } from "./image-input"
import { useDeleteSelection } from "./use-delete-selection"
import { UniqueFieldDropdown } from "./unique-field-dropdown"
import { SearchBox } from "./search-box"
import { CreateRecordDialog, type CopiedField, type PickExistingConfig } from "./create-record-dialog"
import { UpdateRecordDialog } from "./update-record-dialog"
import { PromoteDialog, type PromoteConfig } from "./promote-dialog"
import { AssigneesCell, type AssigneesConfig } from "./assignees-cell"
import { FeeDialog, type FeeUpdateConfig } from "./fee-dialog"
import { PrintDocumentsDialog, type PrintDocumentsConfig } from "./print-documents-dialog"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

// The main table page's own client island - everything here used to be
// plain server-rendered markup (page.tsx fetches rows/columns straight
// from the URL's own sort/filter/search/page, still true), but bulk
// delete needs a checkbox per row and one shared "what's checked" state
// across the whole table PLUS the button beside "Create" - state a
// Server Component can't hold, so both live here together. Unlike
// EmbeddedDataTable (checkboxes only appear once its own "Delete" is
// clicked, since that same column doubles as the FK picker's value-pick
// UI), the checkbox column here is always visible - "Delete" just stays
// disabled until something's checked, then opens a confirm dialog
// instead of becoming its own "Confirm Delete" state in place.
// "columns" are bare column names (the rows' own keys); "alias" is what
// turns one back into the "alias.column" reference the header's sort/filter
// requests need (qualifyField) - passed in from page.tsx, which already
// has it, so the headers work on first render without waiting for the
// client-side metadata fetch.
// One Create and one Edit over several tables, instead of a separate form
// per table - e.g. on Enrollments, the student's fields and the course in
// one form, written by one joined query. "alsoFrom" are the other tables;
// the queries create / update all of them (see fetchFormMetadata).
export interface CombinedForms {
  alsoFrom: string[]
  createQueryId: string
  updateQueryId: string
  // Headings for the two dialogs, e.g. "New student enrollment".
  createTitle?: string
  updateTitle?: string
  // Create starts by picking an existing row of the other table (e.g. a
  // student) - "New …" there opens the full combined form.
  pickExisting?: PickExistingConfig
  // Fields filled from the row a foreign key points at, shown locked in
  // both forms - e.g. the session from the picked class.
  copied?: CopiedField[]
  // Fields only the owner may fill in (e.g. a student's discount) - left
  // out of both forms for anyone else. formHidden is what page.tsx works
  // out from it for the signed-in user.
  ownerOnly?: string[]
  formHidden?: string[]
  // Fields the Edit form never shows - changed elsewhere (e.g. discounts, by "Fee").
  updateHidden?: string[]
}

export function MainTable({
  backendId,
  alias,
  columns,
  rows,
  ownColumns,
  distinctQueryId,
  combined,
  promote,
  assignees,
  feeUpdate,
  printDocuments,
}: {
  // A "Print document" button for the ticked rows - see PrintDocumentsDialog.
  printDocuments?: PrintDocumentsConfig
  // A "Fee" button beside Edit on every card - see FeeDialog.
  feeUpdate?: FeeUpdateConfig
  // A "Promote" button for the ticked rows (student class details): new
  // enrollments in a picked class - see PromoteDialog.
  promote?: PromoteConfig
  backendId: string
  alias: string | undefined
  columns: string[]
  rows: Record<string, unknown>[]
  // The columns the list query can sort/filter by (under "alias"). Any
  // other column is shown with a plain header. Absent: all of them.
  ownColumns?: string[]
  // The query the column dropdowns list values with - "<table>.distinct-
  // values" by default, or a joined query's own (it covers joined columns).
  distinctQueryId?: string
  // Create / Edit spanning several tables through joined queries (see
  // CombinedForms). Absent: this table's own create / update.
  combined?: CombinedForms
  // A column of people assigned to the row (e.g. a course's class teachers),
  // edited from a searchable user dropdown - see AssigneesCell.
  assignees?: AssigneesConfig
}) {
  const { refresh } = useTableRefresh()
  const [confirmOpen, setConfirmOpen] = useState(false)

  const { data: metadata } = useQuery({
    queryKey: ["chunk-meta", backendId],
    queryFn: () => fetchChunkMetadata(backendId),
  })
  // A joined table's columns (e.g. students' "dateOfBirth" on Enrollments)
  // get their types from that table, so dates are formatted there too;
  // this table's own columns win on a shared name.
  const relatedBackendId = combined?.alsoFrom[0]
  const { data: relatedMetadata } = useQuery({
    queryKey: ["chunk-meta", relatedBackendId],
    queryFn: () => fetchChunkMetadata(relatedBackendId!),
    enabled: Boolean(relatedBackendId),
  })
  const fieldDataTypes = { ...buildFieldDataTypes(relatedMetadata), ...buildFieldDataTypes(metadata) }

  const { checkedValues, deleting, deleteError, canDelete, rowIdentityKey, toggleRow, setRows, resetSelection, confirmDelete } =
    useDeleteSelection(backendId, metadata, () => refresh())

  // Promoting creates rows of this table, through its bulk-create.
  const canPromote =
    Boolean(promote) && metadata?.permissions?.canCreate !== false && Boolean(metadata?.bulkQueries?.["bulk-create"])
  const selectable = canDelete || canPromote || Boolean(printDocuments)
  const rowValueOf = (row: Record<string, unknown>) => (rowIdentityKey ? String(row[rowIdentityKey] ?? "") : "")
  const pageValues = rows.map(rowValueOf).filter(Boolean)
  const wholePageChecked = pageValues.length > 0 && pageValues.every((value) => checkedValues.has(value))
  // Only this page's ticked rows - the ones whose details are on screen.
  const selectedRows = rows.filter((row) => checkedValues.has(rowValueOf(row)))

  async function handleConfirm() {
    const ok = await confirmDelete()
    if (ok) {
      setConfirmOpen(false)
    }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <SearchBox />
        <div className="flex flex-wrap items-center gap-2">
          {canPromote && promote && (
            <PromoteDialog
              config={promote}
              rows={selectedRows}
              onDone={() => {
                resetSelection()
                refresh()
              }}
            />
          )}
          {printDocuments && <PrintDocumentsDialog config={printDocuments} rows={selectedRows} />}
          {canDelete && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={checkedValues.size === 0}
              onClick={() => setConfirmOpen(true)}
            >
              {`Delete${checkedValues.size > 0 ? ` (${checkedValues.size})` : ""}`}
            </Button>
          )}
          {/* The bulk (Excel) upload stays available as a feature (bulk-create
              queries, BulkCreateDialog), just not as a button here. */}
          <CreateRecordDialog
            backendId={backendId}
            alsoFrom={combined?.alsoFrom}
            queryId={combined?.createQueryId}
            title={combined?.createTitle}
            pickExisting={combined?.pickExisting}
            copied={combined?.copied}
            hidden={combined?.formHidden}
          />
        </div>
      </div>

      {/* Every column as a chip - its sort arrows and value filter - instead
          of table headers, so nothing needs scrolling sideways. */}
      {columns.length > 0 && (
        // One row: "Select all" stays put, the chips scroll sideways when they
        // don't fit (their filter menus open above the page, so nothing's cut).
        <div className="mb-3 flex items-center gap-1.5">
          {selectable && (
            <label className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-admin-border bg-admin-surface px-3 py-1 text-xs text-admin-text">
              <input
                type="checkbox"
                checked={wholePageChecked}
                disabled={pageValues.length === 0}
                onChange={() => setRows(pageValues, !wholePageChecked)}
                className="size-3.5 accent-admin-primary"
              />
              Select all
            </label>
          )}
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin] [&>*]:shrink-0 [&>*]:whitespace-nowrap">
          {/* A photo column is the cards' avatar - nothing to sort or filter. */}
          {columns.filter((column) => !isImageColumn(column)).map((column) =>
            !ownColumns || ownColumns.includes(column) ? (
              <UniqueFieldDropdown
                key={column}
                chip
                queryId={distinctQueryId ?? `${backendId}.distinct-values`}
                field={qualifyField(alias, column)}
                label={columnLabel(column)}
              />
            ) : (
              <span
                key={column}
                title="From a joined table - can't sort or filter by it"
                className="inline-flex items-center rounded-full border border-dashed border-admin-border px-3 py-1 text-xs text-admin-muted"
              >
                {columnLabel(column)}
              </span>
            )
          )}
          </div>
        </div>
      )}

      {/* One long card per row: the first column as its title (with the
          photo, if the row has one), every other column as label + value. */}
      <div className="flex flex-col gap-2">
        {rows.map((row, index) => {
          const rowValue = rowValueOf(row)
          const checked = checkedValues.has(rowValue)
          const imageColumn = columns.find((column) => isImageColumn(column))
          const [titleColumn, ...rest] = columns.filter((column) => column !== imageColumn)
          const cell = (column: string) =>
            assignees?.column === column ? (
              <AssigneesCell row={row} config={assignees} />
            ) : (
              formatCellValue(fieldDataTypes[column], row[column], column) || <span className="text-admin-muted">—</span>
            )
          return (
            <div
              key={rowValue || index}
              className={`rounded-xl border bg-admin-surface p-3 sm:p-4 ${
                checked ? "border-admin-primary ring-1 ring-admin-primary" : "border-admin-border"
              }`}
            >
              <div className="flex items-center gap-3">
                {selectable && (
                  <input
                    type="checkbox"
                    aria-label="Select this row"
                    checked={checked}
                    disabled={!rowValue}
                    onChange={() => toggleRow(rowValue)}
                    className="size-4 shrink-0 accent-admin-primary"
                  />
                )}
                <RowAvatar url={imageColumn ? row[imageColumn] : null} name={titleColumn ? String(row[titleColumn] ?? "") : ""} />
                <div className="min-w-0 flex-1">
                  {titleColumn && (
                    <div className="break-words text-base font-semibold text-admin-text">{cell(titleColumn)}</div>
                  )}
                </div>
                {columns.length > 0 && (
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    {feeUpdate && <FeeDialog config={feeUpdate} row={row} />}
                    <UpdateRecordDialog
                      backendId={backendId}
                      row={row}
                      alsoFrom={combined?.alsoFrom}
                      queryId={combined?.updateQueryId}
                      title={combined?.updateTitle}
                      copied={combined?.copied}
                      hidden={[...(combined?.formHidden ?? []), ...(combined?.updateHidden ?? [])]}
                    />
                  </div>
                )}
              </div>
              {rest.length > 0 && (
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                  {rest.map((column) => (
                    <div key={column} className="min-w-0">
                      <dt className="truncate text-[11px] font-medium uppercase tracking-wide text-admin-muted">
                        {columnLabel(column)}
                      </dt>
                      <dd className="break-words text-sm text-admin-text">{cell(column)}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          )
        })}
        {rows.length === 0 && (
          <p className="rounded-xl border border-admin-border bg-admin-surface px-4 py-6 text-center text-admin-muted">
            No rows.
          </p>
        )}
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {checkedValues.size} row{checkedValues.size === 1 ? "" : "s"}?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-admin-muted">This can&apos;t be undone.</p>
          {checkedValues.size > 0 && (
            <div className="max-h-40 space-y-1 overflow-y-auto rounded border border-admin-border bg-admin-surface px-2.5 py-1.5">
              {Array.from(checkedValues).map((id) => (
                <div key={id} className="truncate font-mono text-xs text-admin-muted">
                  {id}
                </div>
              ))}
            </div>
          )}
          {deleteError && <p className="text-sm text-destructive">{deleteError}</p>}
          <DialogFooter>
            <Button variant="outline" type="button" disabled={deleting} onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" type="button" disabled={deleting} onClick={handleConfirm}>
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** "studentName" -> "Student name", "SSSMID" stays, "adhaarCardId" -> "Adhaar card id". */
export function columnLabel(column: string): string {
  if (/^[A-Z0-9_]+$/.test(column)) return column
  const words = column
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
