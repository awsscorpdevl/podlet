"use client"

import { useState } from "react"
import type { ChunkMetadata } from "./chunk-metadata"

// Shared between EmbeddedDataTable (the dialog-driven table, checkbox
// column only appears once its own "Delete" is clicked) and MainTable
// (checkboxes always visible, "Delete" just opens a confirm dialog) -
// both need the same underlying "which rows are checked, what DSL does
// that turn into, send it" logic, but present the checking/confirming
// step differently, so that presentation stays local to each component
// rather than baked in here.
export function useDeleteSelection(backendId: string, metadata: ChunkMetadata | null | undefined, onDeleted: () => void) {
  const [checkedValues, setCheckedValues] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const canDelete = metadata?.permissions?.canDelete ?? false
  const primaryKeyColumn = metadata?.columns.find((column) => column.keyType === "primary")
  // "alias.column" - matches how a row's own values come back (see
  // EmbeddedDataTable's own referenceKey), so a checkbox's row can be
  // looked up straight out of the row object it was rendered from.
  const rowIdentityKey = metadata && primaryKeyColumn ? `${metadata.alias}.${primaryKeyColumn.column}` : ""

  // The literal DELETE(...) DSL this selection would send - a single id
  // and a bracketed list are both valid (see permission-guard.ts's
  // parseDeleteParam), so a one-row selection just skips the brackets.
  const deleteDsl =
    checkedValues.size > 0
      ? `DELETE(CONDITION(${primaryKeyColumn?.column ?? "id"}:${
          checkedValues.size > 1 ? `[${Array.from(checkedValues).join(",")}]` : Array.from(checkedValues)[0]
        }))`
      : ""

  function toggleRow(value: string) {
    setCheckedValues((prev) => {
      const next = new Set(prev)
      if (next.has(value)) {
        next.delete(value)
      } else {
        next.add(value)
      }
      return next
    })
  }

  function resetSelection() {
    setCheckedValues(new Set())
    setDeleteError(null)
  }

  // Returns whether the delete actually succeeded - a caller presenting
  // this as a dialog needs to know before deciding whether to close it
  // (stay open with the error visible on failure, close on success).
  async function confirmDelete(): Promise<boolean> {
    if (checkedValues.size === 0) {
      return false
    }
    setDeleting(true)
    setDeleteError(null)
    try {
      const res = await fetch(`/api/dynamic-api/${encodeURIComponent(backendId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestName: "delete", userId: "demo-user", delete: deleteDsl }),
      })
      const body = await res.json()
      if (!res.ok) {
        throw new Error(body?.error ?? "Request failed")
      }
      setCheckedValues(new Set())
      onDeleted()
      return true
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Request failed")
      return false
    } finally {
      setDeleting(false)
    }
  }

  return {
    checkedValues,
    deleting,
    deleteError,
    canDelete,
    rowIdentityKey,
    deleteDsl,
    toggleRow,
    resetSelection,
    confirmDelete,
  }
}
