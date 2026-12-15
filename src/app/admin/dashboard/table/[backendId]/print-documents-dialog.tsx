"use client"

import { useState } from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import { Printer } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { fetchTemplates, logPrint } from "../../documents/document-data"
import { kindLabel, sheetGrid, sourceOf } from "../../documents/document-model"
import { printDocuments } from "../../documents/print-documents"

// "Print document" beside Promote / Delete (the owner only): the ticked
// rows, printed with one of the documents designed on this table's own
// list query (Documents -> e.g. an ID card made from Enrollments). Each
// print is recorded in DocumentPrints, like printing from Documents.
export interface PrintDocumentsConfig {
  // The list query the documents were designed on, e.g. "enrollments.get-with-details".
  sourceQueryId: string
  userId: string
}

export function PrintDocumentsDialog({ config, rows }: { config: PrintDocumentsConfig; rows: Record<string, unknown>[] }) {
  const [open, setOpen] = useState(false)
  const [printingId, setPrintingId] = useState<string | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const idColumn = sourceOf(config.sourceQueryId)?.idColumn ?? "id"

  const templates = useQuery({
    queryKey: ["doc-templates"],
    queryFn: fetchTemplates,
    enabled: open,
  })
  const mine = (templates.data ?? []).filter((t) => t.isActive && t.sourceQueryId === config.sourceQueryId)

  async function print(templateId: string) {
    const template = mine.find((t) => t.id === templateId)
    if (!template || rows.length === 0) return
    setPrintingId(templateId)
    setMessage(null)
    try {
      await printDocuments(template, rows)
      await logPrint(template.id, rows.map((row) => String(row[idColumn] ?? "")), config.userId)
        .then(() => setMessage({ ok: true, text: `Sent ${rows.length} to print.` }))
        .catch((err) =>
          // The print itself went ahead; only its record failed.
          setMessage({ ok: false, text: `Printed, but not recorded: ${err instanceof Error ? err.message : err}` })
        )
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Print failed" })
    } finally {
      setPrintingId(null)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setMessage(null)
      }}
    >
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" disabled={rows.length === 0} />}>
        <Printer aria-hidden className="size-3.5" />
        {`Print document${rows.length > 0 ? ` (${rows.length})` : ""}`}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Print for {rows.length} ticked</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {templates.isPending && <p className="text-sm text-admin-muted">Loading documents…</p>}
          {templates.error && <p className="text-sm text-destructive">{templates.error.message}</p>}
          {templates.data && mine.length === 0 && (
            <p className="text-sm text-admin-muted">
              No documents for this list yet.{" "}
              <Link href="/admin/dashboard/documents" className="underline">
                Design one in Documents
              </Link>
              .
            </p>
          )}
          {mine.map((template) => {
            const grid = sheetGrid(template)
            return (
              <div
                key={template.id}
                className="flex items-center gap-3 rounded-lg border border-admin-border bg-admin-surface px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-admin-text">{template.name}</div>
                  <div className="text-xs text-admin-muted">
                    {kindLabel(template.kind)} · {template.widthMm} × {template.heightMm} mm
                    {grid.sheet ? ` · ${grid.cols * grid.rows} per ${grid.sheet.label}` : ""}
                  </div>
                </div>
                <Button size="sm" disabled={printingId !== null} onClick={() => print(template.id)}>
                  {printingId === template.id ? "Opening…" : "Print"}
                </Button>
              </div>
            )
          })}
          {message && <p className={`text-sm ${message.ok ? "text-admin-muted" : "text-destructive"}`}>{message.text}</p>}
          {mine.length > 0 && (
            <p className="text-xs text-admin-muted">In the print window, set margins to “None” and scale to 100% so sizes come out exact.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
