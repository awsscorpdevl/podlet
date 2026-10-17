"use client"

import { useState } from "react"
import { ListChecks } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { EmbeddedDataTable } from "./embedded-data-table"
import { escapeConditionLiteral } from "./client-conditions"

// Opened from a table-access row inside ManagePermissionsDialog's own
// inline-editable list (canCreate/canDelete are already toggled
// directly in that table, no dialog needed for those) - a "second
// window" onto that one table's own FieldAccess rows, inline-editable
// the same way via EmbeddedDataTable's own "inlineEditable".
export function TableAccessFieldAccessDialog({ row }: { row: Record<string, unknown> }) {
  const [open, setOpen] = useState(false)
  const tableAccessId = String(row["TA.id"] ?? "")
  const tableName = String(row["TA.tableName"] ?? tableAccessId)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" variant="outline" disabled={!tableAccessId} />}>
        <ListChecks aria-hidden className="size-3.5" />
        Field Access
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-4xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>
            Field access for <span className="font-mono">{tableName}</span>
          </DialogTitle>
        </DialogHeader>
        <EmbeddedDataTable
          backendId="field-access"
          fixedClientCondition={`FA.tableAccessId = "${escapeConditionLiteral(tableAccessId)}"`}
          inlineEditable
        />
      </DialogContent>
    </Dialog>
  )
}
