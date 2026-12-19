"use client"

import { useState } from "react"
import { IndianRupee } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { callQuery } from "@/lib/query/client"
import { formatCellValue } from "@/lib/format-cell-value"
import { useTableRefresh } from "./table-refresh"
import { INPUT_CLASS } from "./create-record-dialog"

// "Fee" on a row (Enrollments: the owner only) - a small form of its own for
// the discounts, apart from the general Edit, sent to its own query (e.g.
// enrollments.update-fee). Each discount sits under the fee it comes off,
// with what's left worked out as you type. A discount below 0 or more than
// its fee can't be saved - checked here, and again by the query itself.
export interface FeeUpdateConfig {
  queryId: string
  // The dialog's heading (default "Fee and discount").
  title?: string
  // The row's own id column (default "id").
  idColumn?: string
  fields: {
    // The discount column, e.g. "discountOnFee".
    field: string
    // The row's column with the fee it comes off, e.g. "courseFee".
    feeColumn: string
    // e.g. "Course fee".
    label: string
  }[]
}

const AMOUNT = /^\d+(\.\d{1,2})?$/

export function FeeDialog({ config, row }: { config: FeeUpdateConfig; row: Record<string, unknown> }) {
  const { refresh } = useTableRefresh()
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const id = String(row[config.idColumn ?? "id"] ?? "")
  const feeOf = (column: string) => Number(row[column] ?? 0) || 0
  const rupees = (amount: number) => formatCellValue(undefined, amount, "fee")

  // What's wrong with one discount, or null when it's fine.
  function problemOf(field: FeeUpdateConfig["fields"][number]): string | null {
    const text = (values[field.field] ?? "").trim()
    if (text === "") return "Enter an amount (0 for no discount)."
    if (text.startsWith("-")) return "A discount can't be negative."
    if (!AMOUNT.test(text)) return "Rupees only, e.g. 500 or 99.50."
    if (Number(text) > feeOf(field.feeColumn)) return `Can't be more than the ${field.label.toLowerCase()} (${rupees(feeOf(field.feeColumn))}).`
    return null
  }
  const problems = config.fields.map(problemOf)
  const invalid = problems.some(Boolean)

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setValues(Object.fromEntries(config.fields.map((f) => [f.field, String(Number(row[f.field] ?? 0) || 0)])))
      setError(null)
    }
  }

  async function handleSubmit() {
    if (invalid || !id) return
    setSubmitting(true)
    setError(null)
    try {
      const body = Object.fromEntries(config.fields.map((f) => [f.field, values[f.field].trim()]))
      const reply = await callQuery<{ result?: { updated?: number } }>(config.queryId, { ...body, id })
      // The query saves nothing (updated 0) if a discount is out of range -
      // e.g. the class's fee changed since this page loaded.
      if (!reply.result?.updated) {
        setError("Not saved: each discount must be from ₹0 up to its fee. Reload the page and try again.")
        return
      }
      setOpen(false)
      refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setSubmitting(false)
    }
  }

  if (!id) return null

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>
        <IndianRupee aria-hidden className="size-3.5" />
        Fee
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{config.title ?? "Fee and discount"}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {config.fields.map((field, index) => {
            const fee = feeOf(field.feeColumn)
            const discount = problems[index] ? null : Number(values[field.field])
            return (
              <div key={field.field} className="flex flex-col gap-1.5 rounded-lg border border-admin-border p-3">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-admin-muted">{field.label}</span>
                  <span className="font-medium text-admin-text">{rupees(fee)}</span>
                </div>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="text-admin-muted">Discount (₹)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={values[field.field] ?? ""}
                    onChange={(e) => setValues((v) => ({ ...v, [field.field]: e.target.value }))}
                    aria-invalid={Boolean(problems[index])}
                    className={INPUT_CLASS}
                  />
                </label>
                {problems[index] ? (
                  <span className="text-xs text-destructive">{problems[index]}</span>
                ) : (
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="text-admin-muted">After discount</span>
                    <span className="font-semibold text-admin-text">{rupees(fee - (discount ?? 0))}</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <DialogFooter>
          <Button variant="outline" type="button" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={submitting || invalid} onClick={handleSubmit}>
            {submitting ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
