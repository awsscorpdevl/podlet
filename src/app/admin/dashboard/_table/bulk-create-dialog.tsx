"use client"

import { useState } from "react"
import { useTableRefresh } from "./table-refresh"
import { useQuery } from "@tanstack/react-query"
import { FileSpreadsheet } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { fetchChunkMetadata } from "./chunk-metadata"
import { BulkUploadPanel } from "./bulk-upload-panel"

// "Bulk create" button -> a dialog to download this resource's own Excel
// template and upload a filled-in copy (BulkUploadPanel, for its
// "bulk-create" query). Only offered on a "user" table (a tenant's own,
// e.g. "Students" - never a platform "system" table) whose chunk actually
// has a "bulk-create" query, and only to someone who can create on it -
// same fail-closed rule as CreateRecordDialog.
export function BulkCreateDialog({ backendId }: { backendId: string }) {
  const { refresh } = useTableRefresh()
  const [open, setOpen] = useState(false)

  const { data: metadata } = useQuery({
    queryKey: ["chunk-meta", backendId],
    queryFn: () => fetchChunkMetadata(backendId),
  })

  const bulkCreate = metadata?.bulkCreate
  if (!metadata || metadata.tableType !== "user" || !bulkCreate || metadata.permissions?.canCreate === false) {
    return null
  }
  // Each column's real Postgres type - what tells the template and the
  // parser which columns hold dates (see bulk-excel.ts).
  const dataTypes = Object.fromEntries(metadata.columns.map((column) => [column.column, column.dataType]))
  const enumValues = Object.fromEntries(
    metadata.columns.filter((column) => column.enumValues).map((column) => [column.column, column.enumValues!])
  )

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>
        <FileSpreadsheet aria-hidden className="size-3.5" />
        Bulk create
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>
            Bulk create <span className="font-mono">{backendId}</span>
          </DialogTitle>
        </DialogHeader>
        {/* Remounted on every open (Dialog unmounts closed content), so it
            always starts empty. */}
        <BulkUploadPanel
          backendId={backendId}
          requestName="bulk-create"
          description={bulkCreate}
          dataTypes={dataTypes}
          enumValues={enumValues}
          onCancel={() => setOpen(false)}
          onDone={() => {
            setOpen(false)
            refresh()
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
