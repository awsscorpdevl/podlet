"use client"

import { useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { Download, FileSpreadsheet, Upload } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { fetchChunkMetadata } from "./chunk-metadata"
import { downloadBulkTemplate, parseBulkSheet, type ParsedBulkSheet } from "./bulk-excel"

const PREVIEW_ROWS = 5

interface RowError {
  row: number
  field: string
  error: string
}

// "Bulk create" button -> a dialog to download this resource's own Excel
// template and upload a filled-in copy. Only offered on a "user" table
// (a tenant's own, e.g. "Students" - never a platform "system" table)
// whose chunk actually has a "bulk-create" query, and only to someone who
// can create on it - same fail-closed rule as CreateRecordDialog. The
// uploaded sheet's header row is checked against the template before
// anything is parsed (see bulk-excel.ts's parseBulkSheet), then every row
// goes to "bulk-create" in one request - all saved, or none.
export function BulkCreateDialog({ backendId }: { backendId: string }) {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [fileName, setFileName] = useState<string | null>(null)
  const [parsed, setParsed] = useState<ParsedBulkSheet | null>(null)
  const [parsing, setParsing] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<RowError[]>([])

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

  function reset() {
    setFileName(null)
    setParsed(null)
    setError(null)
    setRowErrors([])
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
  }

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      reset()
    }
  }

  async function handleFile(file: File | undefined) {
    if (!file || !bulkCreate) return
    reset()
    setFileName(file.name)
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      setError("Upload an .xlsx file - use the template above.")
      return
    }
    setParsing(true)
    try {
      setParsed(await parseBulkSheet(file, bulkCreate.columns, bulkCreate.maxItems, dataTypes))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read this file.")
    } finally {
      setParsing(false)
    }
  }

  async function handleSubmit() {
    if (!parsed || !bulkCreate) return
    setSubmitting(true)
    setError(null)
    setRowErrors([])
    try {
      const res = await fetch(`/api/dynamic-api/${encodeURIComponent(backendId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestName: "bulk-create", [bulkCreate.field]: parsed.rows }),
      })
      const body = await res.json()
      if (!res.ok) {
        if (Array.isArray(body?.rowErrors)) {
          setRowErrors(body.rowErrors)
        }
        throw new Error(body?.error ?? "Request failed")
      }
      setOpen(false)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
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

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-admin-border bg-admin-surface-soft px-3 py-2.5">
            <div className="min-w-0 text-sm">
              <p className="font-medium text-admin-text">1. Download the template</p>
              <p className="text-xs text-admin-muted">
                Columns: <span className="font-mono">{bulkCreate.columns.join(", ")}</span> · up to {bulkCreate.maxItems}{" "}
                rows. Don&apos;t rename or reorder the headers.
              </p>
              <p className="text-xs text-admin-muted">
                {bulkCreate.requiredColumns.length > 0 ? (
                  <>
                    Required: <span className="font-mono">{bulkCreate.requiredColumns.join(", ")}</span> - other
                    columns may be left blank.
                  </>
                ) : (
                  "Every column may be left blank."
                )}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="shrink-0"
              onClick={() => downloadBulkTemplate(backendId, bulkCreate.columns, dataTypes)}
            >
              <Download aria-hidden className="size-3.5" />
              Template
            </Button>
          </div>

          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-medium text-admin-text">2. Upload the filled-in sheet</p>
            <label
              onDragOver={(event) => {
                event.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault()
                setDragging(false)
                handleFile(event.dataTransfer.files[0])
              }}
              className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors ${
                dragging ? "border-admin-primary bg-admin-primary-soft" : "border-admin-border hover:bg-admin-surface-soft"
              }`}
            >
              <Upload aria-hidden className="size-5 text-admin-muted" />
              <span className="text-sm text-admin-text">
                {parsing ? "Reading…" : (fileName ?? "Drop the .xlsx file here, or click to choose")}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                onChange={(event) => handleFile(event.target.files?.[0])}
              />
            </label>
          </div>

          {parsed && (
            <div className="flex flex-col gap-1.5">
              <p className="text-sm text-admin-text">
                {parsed.rows.length} row{parsed.rows.length === 1 ? "" : "s"} ready
              </p>
              <div className="overflow-x-auto rounded-lg border border-admin-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-admin-surface-soft text-admin-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">Row</th>
                      {bulkCreate.columns.map((column) => (
                        <th key={column} className="whitespace-nowrap px-3 py-2 font-medium">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.slice(0, PREVIEW_ROWS).map((row, index) => (
                      <tr key={index} className="border-t border-admin-border">
                        <td className="px-3 py-1.5 text-admin-muted">{parsed.sheetRowNumbers[index]}</td>
                        {bulkCreate.columns.map((column) => (
                          <td key={column} className="whitespace-nowrap px-3 py-1.5 text-admin-text">
                            {row[column] ??
                              (bulkCreate.requiredColumns.includes(column) ? (
                                <span className="text-destructive">missing</span>
                              ) : (
                                <span className="text-admin-muted">-</span>
                              ))}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {parsed.rows.length > PREVIEW_ROWS && (
                <p className="text-xs text-admin-muted">+ {parsed.rows.length - PREVIEW_ROWS} more</p>
              )}
            </div>
          )}

          {parsed && parsed.problems.length > 0 && (
            <div className="flex flex-col gap-1">
              <p className="text-sm text-destructive">
                Fix {parsed.problems.length} cell{parsed.problems.length === 1 ? "" : "s"} in the sheet and upload it again:
              </p>
              <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded border border-destructive/40 px-2.5 py-1.5 text-xs text-destructive">
                {parsed.problems.map((problem, index) => (
                  <li key={index}>
                    Excel row {problem.sheetRow}, <span className="font-mono">{problem.field}</span>: {problem.error}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          {rowErrors.length > 0 && parsed && (
            <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded border border-destructive/40 px-2.5 py-1.5 text-xs text-destructive">
              {rowErrors.map((rowError, index) => (
                <li key={index}>
                  Excel row {parsed.sheetRowNumbers[rowError.row] ?? rowError.row + 2}
                  {rowError.field !== "*" && (
                    <>
                      , <span className="font-mono">{rowError.field}</span>
                    </>
                  )}
                  : {rowError.error}
                </li>
              ))}
            </ul>
          )}
        </div>

        <DialogFooter className="shrink-0">
          <Button variant="outline" type="button" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!parsed || parsed.problems.length > 0 || parsing || submitting}
            onClick={handleSubmit}
          >
            {submitting ? "Creating…" : `Create ${parsed ? parsed.rows.length : ""} record${parsed?.rows.length === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
