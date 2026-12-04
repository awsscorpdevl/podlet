"use client"

import { useRef, useState } from "react"
import { Download, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { ChunkBulkCreate } from "./chunk-metadata"
import { queryUrl } from "@/lib/query/client"
import {
  downloadBulkTemplate,
  parseBulkSheet,
  type ColumnDataTypes,
  type ColumnEnumValues,
  type ParsedBulkSheet,
} from "./bulk-excel"

const PREVIEW_ROWS = 5

interface RowError {
  row: number
  field: string
  error: string
}

// The whole Excel round trip for ONE bulk request ("bulk-create", or a
// hand-authored one like students' "create-with-class"): download its
// template, upload a filled-in copy (headers checked against the template,
// dates normalized - see bulk-excel.ts), preview, then send every row in one
// request - all saved, or none. Shared by BulkCreateDialog and the
// standalone bulk upload page, so both behave identically.
//
// "description" is that request's own entry from the chunk's GET
// (bulkQueries/bulkCreate - columns, required columns, row cap, body field).
// "dataTypes" maps a column to its Postgres type, for date handling; a
// column it doesn't list (e.g. "academicClassId" on a students upload) is
// treated as plain text.
export function BulkUploadPanel({
  backendId,
  requestName,
  description,
  dataTypes,
  enumValues = {},
  onDone,
  onCancel,
}: {
  backendId: string
  requestName: string
  description: ChunkBulkCreate
  dataTypes: ColumnDataTypes
  // Enum columns' allowed values: a pick-list in the template, checked on upload.
  enumValues?: ColumnEnumValues
  onDone: (createdCount: number) => void
  onCancel?: () => void
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [parsed, setParsed] = useState<ParsedBulkSheet | null>(null)
  const [parsing, setParsing] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<RowError[]>([])

  function reset() {
    setFileName(null)
    setParsed(null)
    setError(null)
    setRowErrors([])
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
  }

  async function handleFile(file: File | undefined) {
    if (!file) return
    reset()
    setFileName(file.name)
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      setError("Upload an .xlsx file - use the template above.")
      return
    }
    setParsing(true)
    try {
      setParsed(await parseBulkSheet(file, description.columns, description.maxItems, dataTypes, enumValues))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read this file.")
    } finally {
      setParsing(false)
    }
  }

  async function handleSubmit() {
    if (!parsed) return
    setSubmitting(true)
    setError(null)
    setRowErrors([])
    try {
      const res = await fetch(queryUrl(`${backendId}.${requestName}`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [description.field]: parsed.rows }),
      })
      const body = await res.json()
      if (!res.ok) {
        if (Array.isArray(body?.rowErrors)) {
          setRowErrors(body.rowErrors)
        }
        throw new Error(body?.error ?? "Request failed")
      }
      const createdCount = Array.isArray(body?.created) ? body.created.length : parsed.rows.length
      reset()
      onDone(createdCount)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        <div className="flex items-center justify-between gap-3 rounded-lg border border-admin-border bg-admin-surface-soft px-3 py-2.5">
          <div className="min-w-0 text-sm">
            <p className="font-medium text-admin-text">1. Download the template</p>
            <p className="text-xs text-admin-muted">
              Columns: <span className="font-mono">{description.columns.join(", ")}</span> · up to {description.maxItems}{" "}
              rows. Don&apos;t rename or reorder the headers.
            </p>
            <p className="text-xs text-admin-muted">
              {description.requiredColumns.length > 0 ? (
                <>
                  Required: <span className="font-mono">{description.requiredColumns.join(", ")}</span> - other columns
                  may be left blank.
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
            onClick={() => downloadBulkTemplate(`${backendId}-${requestName}`, description.columns, dataTypes, enumValues)}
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
                    {description.columns.map((column) => (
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
                      {description.columns.map((column) => (
                        <td key={column} className="whitespace-nowrap px-3 py-1.5 text-admin-text">
                          {row[column] ??
                            (description.requiredColumns.includes(column) ? (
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

      <div className="flex shrink-0 justify-end gap-2">
        {onCancel && (
          <Button variant="outline" type="button" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="button" disabled={!parsed || parsed.problems.length > 0 || parsing || submitting} onClick={handleSubmit}>
          {submitting ? "Creating…" : `Create ${parsed ? parsed.rows.length : ""} record${parsed?.rows.length === 1 ? "" : "s"}`}
        </Button>
      </div>
    </div>
  )
}
