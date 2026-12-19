"use client"

import { useState } from "react"
import { useTableRefresh } from "./table-refresh"
import { useQuery } from "@tanstack/react-query"
import { Pencil } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import {
  checkFieldRules,
  fetchFieldRules,
  fetchFormMetadata,
  orderColumns,
  type ChunkColumnMetadata,
} from "./chunk-metadata"
import { callQuery } from "@/lib/query/client"
import { ForeignKeyPickerDialog } from "./foreign-key-picker-dialog"
import { ImageInput } from "./image-input"
import { isImageColumn } from "@/lib/format-cell-value"
import { ForeignKeyLabel, useCopiedValues, type CopiedField } from "./foreign-key-label"
import { CopiedInput } from "./create-record-dialog"

// "Edit" button on a row -> a dialog with one field per column this
// user can READ, prefilled from that row's own current values (same
// per-field metadata as CreateRecordDialog, but this time the read/
// update split actually matters): a column this user can only read
// still shows, so its current value stays visible, but its input is
// disabled - only a column with canUpdate stays editable. A foreign key
// column gets the same ForeignKeyPickerDialog "second window" as
// create, unless it isn't updatable, in which case its own picker
// button is disabled too. The row's own id (primary key) isn't shown - it
// can't be changed, and only says which row the update is for.
//
// alsoFrom / queryId: one form over several tables, sent to one query that
// updates them all - e.g. on Enrollments, the course plus the student's
// details, to enrollments.update-with-details (see fetchFormMetadata). The
// row is the main table's (its id says which row), and its other keys
// already carry the joined tables' values under their column names.
//
// copied: fields that follow the row a foreign key points at (e.g. an
// enrollment's session follows its class) - shown locked and not sent;
// the update query works them out itself from the picked row.
export function UpdateRecordDialog({
  backendId,
  row,
  onUpdated,
  label = "Edit",
  alsoFrom = [],
  queryId,
  title,
  copied = NO_COPIED,
  hidden = NO_HIDDEN,
}: {
  backendId: string
  row: Record<string, unknown>
  // Columns left out of the form (never sent, so left as they are).
  hidden?: string[]
  onUpdated?: () => void
  // The button's text.
  label?: string
  alsoFrom?: string[]
  queryId?: string
  // The dialog's heading (default: "Update <table>").
  title?: string
  copied?: CopiedField[]
}) {
  const { refresh } = useTableRefresh()
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [fkField, setFkField] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  // A field's format error goes away as soon as it's edited.
  function clearFieldError(name: string) {
    setFieldErrors((current) => {
      if (!(name in current)) return current
      const next = { ...current }
      delete next[name]
      return next
    })
  }

  const { data: metadata } = useQuery({
    queryKey: ["form-meta", backendId, ...alsoFrom],
    queryFn: () => fetchFormMetadata(backendId, alsoFrom),
  })
  // The query's format rules (e.g. 10-digit mobile number), checked on Save for the fields being changed.
  const updateQueryId = queryId ?? `${backendId}.update`
  const { data: rules } = useQuery({
    queryKey: ["field-rules", updateQueryId],
    queryFn: () => fetchFieldRules(updateQueryId),
    enabled: open,
  })
  const copiedValues = useCopiedValues(copied, metadata?.columns ?? [], values)
  const isCopied = (name: string) => copied.some((rule) => rule.field === name)

  // A date/timestamp column's real value round-trips through
  // NextResponse.json() on the way here, which turns whatever Postgres
  // (via node-pg) returned into a fixed-format ISO string - always
  // "YYYY-MM-DDTHH:MM:SS.sssZ", even for a plain "date" column (midnight,
  // still full ISO). Native <input type="date">/"datetime-local"> need
  // exactly "YYYY-MM-DD" / "YYYY-MM-DDTHH:MM:SS" with no trailing
  // offset - slicing the fixed-position substring extracts that without
  // parsing back into a Date and risking a LOCAL-timezone conversion
  // shifting the displayed value away from what's actually stored.
  function formatForInput(dataType: string | undefined, raw: unknown): string {
    const text = raw === null || raw === undefined ? "" : String(raw)
    if (dataType === "date") {
      return text.slice(0, 10)
    }
    // node-pg returns "time with time zone" as "HH:MM:SS+OO" - the
    // trailing offset isn't something <input type="time"> accepts, so
    // without this branch it fell through to "return text" unchanged
    // and the browser silently cleared the field instead of showing
    // the row's actual value.
    if (dataType === "time without time zone" || dataType === "time with time zone") {
      return text.slice(0, 8)
    }
    if (dataType === "timestamp without time zone" || dataType === "timestamp with time zone") {
      return text.slice(0, 19)
    }
    return text
  }

  // A row's own values come back keyed "alias.column" (see
  // EmbeddedDataTable's own referenceKey) - this is the one place that
  // maps them back onto the plain column names CREATE/UPDATE's DSL (and
  // this dialog's own "values" state) already use everywhere else.
  function rowValue(column: string): string {
    if (!metadata) {
      return ""
    }
    const dataType = metadata.columns.find((c) => c.column === column)?.dataType
    return formatForInput(dataType, row[column])
  }

  function canReadField(column: string): boolean {
    return metadata?.permissions?.fields.find((field) => field.field === column)?.canRead ?? false
  }

  function canUpdateField(column: ChunkColumnMetadata): boolean {
    if (column.keyType === "primary") {
      return false
    }
    return metadata?.permissions?.fields.find((field) => field.field === column.column)?.canUpdate ?? false
  }

  // Only fields this user can even see - one this user can't read has
  // no current value worth showing (it was never in "row" to begin
  // with, since GET's own SELECT already left it out), so there's
  // nothing sensible to prefill an input with.
  const visibleColumns = metadata?.columns.filter((column) => canReadField(column.column) && !column.ignoreInUpdate && !hidden.includes(column.column)) ?? []
  const primaryKeyColumn = visibleColumns.find((column) => column.keyType === "primary")
  const rowId = primaryKeyColumn ? rowValue(primaryKeyColumn.column) : ""
  // What the form shows: not the row's own id (it can't change, and means
  // nothing to a reader), names first.
  const formColumns = orderColumns(
    visibleColumns.filter((column) => column.keyType !== "primary"),
    (column) => column.column
  )

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      const seeded: Record<string, string> = {}
      for (const column of visibleColumns) {
        seeded[column.column] = rowValue(column.column)
      }
      setValues(seeded)
      setError(null)
      setFieldErrors({})
      setFkField(null)
    }
  }

  async function handleSubmit() {
    if (!metadata || !rowId) {
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      // Only the fields that are actually editable AND actually changed
      // from the row's own current value - "update" is partial by
      // design (see lib/query/request.ts), and this avoids sending a
      // no-op write for every field a user merely looked at. Each one
      // is its own top-level body property now, not a DSL string -
      // matches applyInputTypeGuard's "TEXT"+"client" dispatch, which
      // reads a field's value straight off the body under its own key.
      const changedColumns = visibleColumns.filter(
        (column) =>
          canUpdateField(column) && !isCopied(column.column) && values[column.column] !== rowValue(column.column)
      )

      if (changedColumns.length === 0) {
        setOpen(false)
        return
      }

      const fields: Record<string, string> = Object.fromEntries(
        changedColumns.map((column) => [column.column, values[column.column] ?? ""])
      )
      // The field a copied one follows always goes along, changed or not -
      // the query works the copied one out from it (e.g. session from the class).
      for (const rule of copied) {
        if (!(rule.from in fields) && values[rule.from]) fields[rule.from] = values[rule.from]
      }
      const problems = checkFieldRules(rules ?? {}, fields)
      setFieldErrors(problems)
      if (Object.keys(problems).length > 0) {
        setError("Please fix the highlighted fields.")
        return
      }

      await callQuery(updateQueryId, { ...fields, id: rowId })
      setOpen(false)
      refresh()
      onUpdated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setSubmitting(false)
    }
  }

  const fkColumn = visibleColumns.find((column) => column.column === fkField)

  // Fail closed: no metadata yet, no row id to target, or nothing at
  // all worth updating (every visible column is read-only), means no
  // button - same "just nothing, not a disabled one" reasoning as
  // CreateRecordDialog's own canCreate check.
  if (!metadata || !rowId || visibleColumns.every((column) => !canUpdateField(column))) {
    return null
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger render={<Button size="sm" variant="outline" />}>
          <Pencil aria-hidden className="size-3.5" />
          {label}
        </DialogTrigger>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-md">
          <DialogHeader className="shrink-0">
            <DialogTitle>
              {title ?? (
                <>
                  Update <span className="font-mono">{backendId}</span>
                </>
              )}
            </DialogTitle>
          </DialogHeader>

          <div className="min-h-56 flex-1 overflow-y-auto">
            <div className="flex flex-col gap-3">
              {formColumns.map((column) => {
                const editable = canUpdateField(column)
                const copy = copied.find((rule) => rule.field === column.column)
                return (
                  <div key={column.column} className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-admin-muted">{column.column}</label>
                    {copy ? (
                      <CopiedInput
                        value={copiedValues[copy.field]}
                        picked={Boolean(values[copy.from])}
                        from={copy.from}
                      />
                    ) : column.keyType === "foreign" && column.backendChunkReference ? (
                      <button
                        type="button"
                        disabled={!editable}
                        onClick={() => setFkField(column.column)}
                        className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-left text-sm text-admin-text hover:enabled:bg-admin-surface-soft disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {values[column.column] ? (
                        <ForeignKeyLabel
                          backendId={column.backendChunkReference}
                          field={column.backendChunkReferenceField ?? "id"}
                          value={values[column.column]}
                        />
                      ) : (
                        `Select from ${column.backendChunkReference}…`
                      )}
                      </button>
                    ) : column.enumValues ? (
                      <select
                        disabled={!editable}
                        value={values[column.column] ?? ""}
                        onChange={(event) => {
                          setValues((v) => ({ ...v, [column.column]: event.target.value }))
                          clearFieldError(column.column)
                        }}
                        className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {/* Only while the row has no value yet - an enum can't be set back to blank text. */}
                        {!values[column.column] && <option value="">Pick one…</option>}
                        {column.enumValues.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    ) : isImageColumn(column.column) && column.table ? (
                      <ImageInput
                        table={column.table}
                        column={column.column}
                        disabled={!editable}
                        value={values[column.column]}
                        onChange={(url) => {
                          setValues((v) => ({ ...v, [column.column]: url }))
                          clearFieldError(column.column)
                        }}
                      />
                    ) : column.dataType === "boolean" ? (
                      <Switch
                        disabled={!editable}
                        checked={values[column.column] === "true"}
                        onCheckedChange={(checked) =>
                          setValues((v) => ({ ...v, [column.column]: checked ? "true" : "false" }))
                        }
                      />
                    ) : column.dataType === "date" ? (
                      <input
                        type="date"
                        disabled={!editable}
                        value={values[column.column] ?? ""}
                        onChange={(event) => {
                          setValues((v) => ({ ...v, [column.column]: event.target.value }))
                          clearFieldError(column.column)
                        }}
                        className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    ) : column.dataType === "time without time zone" || column.dataType === "time with time zone" ? (
                      // No native HTML input carries a UTC offset of its own -
                      // "time with time zone" loses that part here, same
                      // simplification "timestamp with time zone" makes below.
                      <input
                        type="time"
                        step="1"
                        disabled={!editable}
                        value={values[column.column] ?? ""}
                        onChange={(event) => {
                          setValues((v) => ({ ...v, [column.column]: event.target.value }))
                          clearFieldError(column.column)
                        }}
                        className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    ) : column.dataType === "timestamp without time zone" || column.dataType === "timestamp with time zone" ? (
                      <input
                        type="datetime-local"
                        step="1"
                        disabled={!editable}
                        value={values[column.column] ?? ""}
                        onChange={(event) => {
                          setValues((v) => ({ ...v, [column.column]: event.target.value }))
                          clearFieldError(column.column)
                        }}
                        className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    ) : (
                      // Covers "interval" (free-form "2 days 3 hours" syntax -
                      // no native input fits) and everything else.
                      <input
                        type="text"
                        disabled={!editable}
                        value={values[column.column] ?? ""}
                        onChange={(event) => {
                          setValues((v) => ({ ...v, [column.column]: event.target.value }))
                          clearFieldError(column.column)
                        }}
                        className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    )}
                    {fieldErrors[column.column] && (
                      <span className="text-xs text-destructive">{fieldErrors[column.column]}</span>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {error && <p className="shrink-0 text-sm text-destructive">{error}</p>}

          <DialogFooter className="shrink-0">
            <Button variant="outline" type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={submitting} onClick={handleSubmit}>
              {submitting ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {fkColumn?.backendChunkReference && fkColumn.backendChunkReferenceField && (
        <ForeignKeyPickerDialog
          open={fkField !== null}
          onOpenChange={(next) => {
            if (!next) setFkField(null)
          }}
          backendId={fkColumn.backendChunkReference}
          referenceField={fkColumn.backendChunkReferenceField}
          value={values[fkColumn.column] || undefined}
          onSelect={(value) => {
            setValues((v) => ({ ...v, [fkColumn.column]: value }))
            setFkField(null)
          }}
        />
      )}
    </>
  )
}

const NO_COPIED: CopiedField[] = []
const NO_HIDDEN: string[] = []
