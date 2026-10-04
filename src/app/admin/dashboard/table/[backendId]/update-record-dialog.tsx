"use client"

import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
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
import { fetchChunkMetadata, type ChunkColumnMetadata } from "./chunk-metadata"
import { ForeignKeyPickerDialog } from "./foreign-key-picker-dialog"

// "Edit" button on a row -> a dialog with one field per column this
// user can READ, prefilled from that row's own current values (same
// per-field metadata as CreateRecordDialog, but this time the read/
// update split actually matters): a column this user can only read
// still shows, so its current value stays visible, but its input is
// disabled - only a column with canUpdate stays editable. A foreign key
// column gets the same ForeignKeyPickerDialog "second window" as
// create, unless it isn't updatable, in which case its own picker
// button is disabled too. The primary key is always shown, never
// editable - a chunk's own UPDATE(...) pipeline never has anywhere to
// put a changed one anyway (see backend-chunk-sync.service.ts).
export function UpdateRecordDialog({
  backendId,
  row,
  onUpdated,
}: {
  backendId: string
  row: Record<string, unknown>
  onUpdated?: () => void
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [fkField, setFkField] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { data: metadata } = useQuery({
    queryKey: ["chunk-meta", backendId],
    queryFn: () => fetchChunkMetadata(backendId),
  })

  // A row's own values come back keyed "alias.column" (see
  // EmbeddedDataTable's own referenceKey) - this is the one place that
  // maps them back onto the plain column names CREATE/UPDATE's DSL (and
  // this dialog's own "values" state) already use everywhere else.
  function rowValue(column: string): string {
    if (!metadata) {
      return ""
    }
    return String(row[`${metadata.alias}.${column}`] ?? "")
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
  const visibleColumns = metadata?.columns.filter((column) => canReadField(column.column)) ?? []
  const primaryKeyColumn = visibleColumns.find((column) => column.keyType === "primary")
  const rowId = primaryKeyColumn ? rowValue(primaryKeyColumn.column) : ""

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      const seeded: Record<string, string> = {}
      for (const column of visibleColumns) {
        seeded[column.column] = rowValue(column.column)
      }
      setValues(seeded)
      setError(null)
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
      // design (see permission-guard.ts), and this avoids sending a
      // no-op write for every field a user merely looked at. Each one
      // is its own top-level body property now, not a DSL string -
      // matches applyInputTypeGuard's "TEXT"+"client" dispatch, which
      // reads a field's value straight off the body under its own key.
      const changedColumns = visibleColumns.filter(
        (column) => canUpdateField(column) && values[column.column] !== rowValue(column.column)
      )

      if (changedColumns.length === 0) {
        setOpen(false)
        return
      }

      const fields = Object.fromEntries(changedColumns.map((column) => [column.column, values[column.column] ?? ""]))

      const res = await fetch(`/api/dynamic-api/${encodeURIComponent(backendId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestName: "update",
          userId: "demo-user",
          id: rowId,
          ...fields,
        }),
      })
      const body = await res.json()
      if (!res.ok) {
        throw new Error(body?.error ?? "Request failed")
      }
      setOpen(false)
      router.refresh()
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
          Edit
        </DialogTrigger>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-md">
          <DialogHeader className="shrink-0">
            <DialogTitle>
              Update <span className="font-mono">{backendId}</span>
            </DialogTitle>
          </DialogHeader>

          <div className="min-h-56 flex-1 overflow-y-auto">
            <div className="flex flex-col gap-3">
              {visibleColumns.map((column) => {
                const editable = canUpdateField(column)
                return (
                  <div key={column.column} className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-admin-muted">{column.column}</label>
                    {column.keyType === "foreign" && column.backendChunkReference ? (
                      <button
                        type="button"
                        disabled={!editable}
                        onClick={() => setFkField(column.column)}
                        className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-left text-sm text-admin-text hover:enabled:bg-admin-surface-soft disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {values[column.column] || `Select from ${column.backendChunkReference}…`}
                      </button>
                    ) : column.dataType === "boolean" ? (
                      <Switch
                        disabled={!editable}
                        checked={values[column.column] === "true"}
                        onCheckedChange={(checked) =>
                          setValues((v) => ({ ...v, [column.column]: checked ? "true" : "false" }))
                        }
                      />
                    ) : (
                      <input
                        type="text"
                        disabled={!editable}
                        value={values[column.column] ?? ""}
                        onChange={(event) => setValues((v) => ({ ...v, [column.column]: event.target.value }))}
                        className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary disabled:cursor-not-allowed disabled:opacity-50"
                      />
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
