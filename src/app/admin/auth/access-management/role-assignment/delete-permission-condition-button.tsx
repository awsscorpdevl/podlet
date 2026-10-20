"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

// A per-row delete button for "permission-condition" rows, rendered
// alongside UpdatePermissionConditionDialog inside the nested list's own
// trailing action cell (see table-access-field-access-dialog.tsx) -
// EmbeddedDataTable itself has no delete of its own (that's MainTable's
// job, via checkboxes + useDeleteSelection - see its own comment), so
// this is a standalone, single-row equivalent rather than a shared
// mechanism, since there's no other EmbeddedDataTable use asking for
// row-level delete yet. Same confirm-dialog shape as MainTable's own
// bulk delete, just scoped to one id instead of a checked set.
export function DeletePermissionConditionButton({
  row,
  onDeleted,
}: {
  row: Record<string, unknown>
  onDeleted?: () => void
}) {
  const router = useRouter()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const rowId = String(row["PC.id"] ?? "")

  async function handleConfirm() {
    setDeleting(true)
    setError(null)
    try {
      const res = await fetch(`/api/dynamic-api/permission-condition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestName: "delete", userId: "demo-user", id: [rowId] }),
      })
      const body = await res.json()
      if (!res.ok) {
        throw new Error(body?.error ?? "Request failed")
      }
      setConfirmOpen(false)
      router.refresh()
      onDeleted?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setDeleting(false)
    }
  }

  if (!rowId) {
    return null
  }

  return (
    <>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        onClick={() => setConfirmOpen(true)}
        aria-label="Delete permission condition"
      >
        <Trash2 aria-hidden className="size-3.5" />
      </Button>
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this permission condition?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-admin-muted">This can&apos;t be undone.</p>
          {error && <p className="text-sm text-destructive">{error}</p>}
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
