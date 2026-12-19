"use client"

import { useState } from "react"
import type { ChunkMetadata } from "./chunk-metadata"
import { callQuery } from "@/lib/query/client"

// MainTable's own delete logic (EmbeddedDataTable doesn't have bulk
// delete) - kept as its own hook rather than inline so the "which rows
// are checked, build the request, send it" logic stays separate from
// how/when the confirm dialog gets shown.
export function useDeleteSelection(backendId: string, metadata: ChunkMetadata | null | undefined, onDeleted: () => void) {
  const [checkedValues, setCheckedValues] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const canDelete = metadata?.permissions?.canDelete ?? false
  const primaryKeyColumn = metadata?.columns.find((column) => column.keyType === "primary")
  // "alias.column" - matches how a row's own values come back (see
  // EmbeddedDataTable's own referenceKey), so a checkbox's row can be
  // looked up straight out of the row object it was rendered from.
  // Rows are keyed by bare column names (see output-shaper.ts).
  const rowIdentityKey = primaryKeyColumn ? primaryKeyColumn.column : ""

  // Plain array, not a DSL string - matches applyInputTypeGuard's
  // "TEXT_LIST"+"client" dispatch (see static-chunk.ts's "delete"
  // inputType), which reads "id" straight off the body as a bulk-
  // capable list, one value or several, no wrapper syntax either way.
  const deleteIds = Array.from(checkedValues)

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

  // Ticks (or unticks) several rows at once - the header's "whole page" box.
  function setRows(values: string[], checked: boolean) {
    setCheckedValues((prev) => {
      const next = new Set(prev)
      for (const value of values) {
        if (checked) next.add(value)
        else next.delete(value)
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
      await callQuery(`${backendId}.delete`, { id: deleteIds })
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
    toggleRow,
    setRows,
    resetSelection,
    confirmDelete,
  }
}
