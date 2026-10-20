"use client"

import { useState } from "react"
import { ListChecks } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { EmbeddedDataTable } from "./embedded-data-table"
import { escapeConditionLiteral } from "./client-conditions"
import { CreatePermissionConditionDialog } from "./create-permission-condition-dialog"
import { UpdatePermissionConditionDialog } from "./update-permission-condition-dialog"
import { DeletePermissionConditionButton } from "./delete-permission-condition-button"

// Opened from a table-access row inside the per-role-assignment
// permissions page's own inline-editable list (canCreate/canDelete are
// already toggled directly in that table, no dialog needed for those) -
// a "second window" onto that one table's own FieldAccess rows,
// inline-editable the same way via EmbeddedDataTable's own
// "inlineEditable". Each field's own row branches into its own
// collapsible PermissionCondition list via "renderRowExpansion" -
// independent per row, not a single shared selection - since
// PermissionCondition is scoped per FieldAccess now, not per
// TableAccess (see seed-templates.ts's own comment on why).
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
          createInitialValues={{ tableAccessId }}
          inlineEditable
          renderRowExpansion={(fieldRow, fieldAccessId) => {
            const fieldName = String(fieldRow["FA.fieldName"] ?? fieldAccessId)
            return (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-medium text-admin-muted">
                  Permission conditions for <span className="font-mono">{fieldName}</span>
                </p>
                <EmbeddedDataTable
                  backendId="permission-condition"
                  fixedClientCondition={`PC.fieldAccessId = "${escapeConditionLiteral(fieldAccessId)}"`}
                  renderCreateDialog={(onCreated) => (
                    <CreatePermissionConditionDialog
                      fieldAccessId={fieldAccessId}
                      tableName={tableName}
                      fieldName={fieldName}
                      onCreated={onCreated}
                    />
                  )}
                  renderUpdateDialog={(row, onUpdated) => (
                    <div className="flex items-center gap-1.5">
                      <UpdatePermissionConditionDialog
                        row={row}
                        tableName={tableName}
                        fieldName={fieldName}
                        onUpdated={onUpdated}
                      />
                      <DeletePermissionConditionButton row={row} onDeleted={onUpdated} />
                    </div>
                  )}
                />
              </div>
            )
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
