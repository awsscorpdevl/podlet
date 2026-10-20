"use client"

import { useState } from "react"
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
import { PermissionConditionValuePicker } from "./permission-condition-value-picker"

// A special-cased Update dialog for "permission-condition" - swapped in
// via EmbeddedDataTable's own "renderUpdateDialog" (see
// table-access-field-access-dialog.tsx), same reasoning as
// CreatePermissionConditionDialog: "filterValue" is only ever meaningful
// as a real value from the TARGET table's own field, so editing it gets
// the same PermissionConditionValuePicker instead of the generic
// UpdateRecordDialog's plain text input. Only "filterValue" is editable
// here at all - "fieldAccessId" (which field this condition is even
// about) isn't something this dialog lets you change, same as the
// create dialog never asks for it as a free choice either.
export function UpdatePermissionConditionDialog({
  row,
  tableName,
  fieldName,
  onUpdated,
}: {
  row: Record<string, unknown>
  tableName: string
  fieldName: string
  onUpdated?: () => void
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [filterValue, setFilterValue] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const rowId = String(row["PC.id"] ?? "")
  const currentFilterValue = String(row["PC.filterValue"] ?? "")

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setFilterValue(currentFilterValue)
      setError(null)
    }
  }

  async function handleSubmit() {
    if (!rowId) {
      return
    }
    const trimmed = filterValue.trim()
    if (!trimmed) {
      setError('"filterValue" is required.')
      return
    }
    // "update" is partial by design (see permission-guard.ts) - skip the
    // round-trip entirely for a no-op save, same as UpdateRecordDialog's
    // own "changedColumns" check.
    if (trimmed === currentFilterValue) {
      setOpen(false)
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch(`/api/dynamic-api/permission-condition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestName: "update",
          userId: "demo-user",
          id: rowId,
          filterValue: trimmed,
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

  if (!rowId) {
    return null
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>
        <Pencil aria-hidden className="size-3.5" />
        Edit
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-md">
        <DialogHeader className="shrink-0">
          <DialogTitle>
            Update permission condition for{" "}
            <span className="font-mono">
              {tableName}.{fieldName}
            </span>
          </DialogTitle>
        </DialogHeader>

        <div className="flex min-h-56 flex-1 flex-col gap-3 overflow-y-auto">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-admin-muted">Filter value</label>
            <input
              type="text"
              value={filterValue}
              onChange={(event) => setFilterValue(event.target.value)}
              placeholder={`A real ${fieldName} value to restrict rows to…`}
              className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"
            />
          </div>

          <PermissionConditionValuePicker
            tableName={tableName}
            fieldName={fieldName}
            value={filterValue}
            onChange={setFilterValue}
            enabled={open}
          />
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
  )
}
