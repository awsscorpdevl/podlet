"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Plus } from "lucide-react"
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

// A special-cased Create dialog for "permission-condition" - swapped in
// via EmbeddedDataTable's own "renderCreateDialog" (see
// table-access-field-access-dialog.tsx), replacing the generic
// CreateRecordDialog's plain text input for "filterValue" with
// PermissionConditionValuePicker (see its own comment for why).
export function CreatePermissionConditionDialog({
  fieldAccessId,
  tableName,
  fieldName,
  onCreated,
}: {
  fieldAccessId: string
  tableName: string
  fieldName: string
  onCreated?: () => void
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [filterValue, setFilterValue] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setFilterValue("")
      setError(null)
    }
  }

  async function handleSubmit() {
    if (!filterValue.trim()) {
      setError('"filterValue" is required.')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch(`/api/dynamic-api/permission-condition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestName: "create",
          userId: "demo-user",
          id: crypto.randomUUID(),
          fieldAccessId,
          filterValue: filterValue.trim(),
          createdAt: "",
        }),
      })
      const body = await res.json()
      if (!res.ok) {
        throw new Error(body?.error ?? "Request failed")
      }
      setOpen(false)
      router.refresh()
      onCreated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button size="sm" />}>
        <Plus aria-hidden className="size-3.5" />
        Create
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-md">
        <DialogHeader className="shrink-0">
          <DialogTitle>
            Create permission condition for{" "}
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
            {submitting ? "Creating…" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
