"use client"

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmbeddedDataTable } from "./embedded-data-table"
import { FULL_SCREEN_ON_PHONE } from "@/components/mobile-dialog"

// A "second window" onto another chunk's own table - opened from a FK
// field in CreateRecordDialog. Full parity with the main table page
// (sort/filter/search/pagination/create - see EmbeddedDataTable), so
// if the row you want isn't there yet, it can be created right here.
// Clicking a row hands its own referenceField value back to whichever
// field opened this.
export function ForeignKeyPickerDialog({
  open,
  onOpenChange,
  backendId,
  referenceField,
  value,
  onSelect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  backendId: string
  referenceField: string
  // The field's own current value, if it already has one from a prior
  // pick - seeds the table's checkbox so re-opening doesn't look like
  // the earlier selection was forgotten.
  value?: string
  onSelect: (value: string) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`flex max-h-[85vh] flex-col sm:max-w-4xl ${FULL_SCREEN_ON_PHONE}`}>
        <DialogHeader className="shrink-0">
          <DialogTitle>
            Select from <span className="font-mono">{backendId}</span>
          </DialogTitle>
        </DialogHeader>
        <EmbeddedDataTable
          backendId={backendId}
          referenceField={referenceField}
          selection={{
            // Single-select for now - a FK field only ever needs one
            // value. EmbeddedDataTable's own "mode" already supports
            // "multiple" for whenever a multi-value field needs this
            // same picker.
            mode: "single",
            onSelect: (values) => onSelect(values[0]),
            onCancel: () => onOpenChange(false),
            initialSelectedValues: value ? [value] : undefined,
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
