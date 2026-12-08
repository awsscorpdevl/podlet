"use client"

import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { Plus } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { checkFieldRules, fetchFieldRules, fetchFormMetadata, orderColumns } from "./chunk-metadata"
import { callQuery } from "@/lib/query/client"
import { ForeignKeyPickerDialog } from "./foreign-key-picker-dialog"
import { ForeignKeyLabel } from "./foreign-key-label"

// "Create" button -> a dialog with one field per column in this
// chunk's own declared metadata. A foreign key column doesn't get a
// text input - it gets a button that opens ForeignKeyPickerDialog (a
// second, stacked dialog browsing the REFERENCED chunk's own table);
// picking a row there closes it and fills this field with that row's
// own referenced value.
// alsoFrom / queryId: one form over several tables, sent to one query
// that creates them all - e.g. on Enrollments, the student's fields plus
// the course, to enrollments.create-with-details (see fetchFormMetadata).
export function CreateRecordDialog({
  backendId,
  onCreated,
  alsoFrom = [],
  queryId,
  title,
}: {
  backendId: string
  onCreated?: () => void
  alsoFrom?: string[]
  queryId?: string
  // The dialog's heading, e.g. "New student enrollment" (default: the table).
  title?: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [fkField, setFkField] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  // A field's format error goes away as soon as it's edited.
  function clearFieldError(name: string) {
    setFieldErrors((current) => {
      if (!(name in current)) return current
      const next = { ...current }
      delete next[name]
      return next
    })
  }

  // Not gated by "enabled: open" anymore - the trigger button itself
  // needs metadata.permissions.canCreate before it can decide whether
  // to render at all, not just once the dialog is already open.
  const { data: metadata } = useQuery({
    queryKey: ["form-meta", backendId, ...alsoFrom],
    queryFn: () => fetchFormMetadata(backendId, alsoFrom),
  })
  // The query's format rules (e.g. 10-digit mobile number), checked on Save.
  const createQueryId = queryId ?? `${backendId}.create`
  const { data: rules } = useQuery({
    queryKey: ["field-rules", createQueryId],
    queryFn: () => fetchFieldRules(createQueryId),
    enabled: open,
  })

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      // Columns with a default start with it filled in.
      setValues(
        Object.fromEntries(
          (metadata?.columns ?? [])
            .filter((column) => column.defaultValue !== undefined)
            .map((column) => [column.column, column.defaultValue as string])
        )
      )
      setError(null)
      setFieldErrors({})
      setFkField(null)
    }
  }

  async function handleSubmit() {
    if (!metadata) return
    const problems = checkFieldRules(rules ?? {}, values)
    setFieldErrors(problems)
    if (Object.keys(problems).length > 0) {
      setError("Please fix the highlighted fields.")
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      // Direct values, not a "CREATE(field:value,...)" DSL string - each
      // field is its own top-level property, matching permission-
      // guard.ts's applyInputTypeGuard ("TEXT"+"client" reads a field's
      // value straight off the body under its own declared key). A
      // boolean column left untouched has no entry in "values" at all -
      // its Switch default-renders unchecked, so the fallback here has
      // to agree ("false", not "") or an unchanged toggle would silently
      // send an empty string instead of a real boolean value.
      const fields = Object.fromEntries(
        metadata.columns.map((column) => [
          column.column,
          values[column.column] ?? (column.dataType === "boolean" ? "false" : ""),
        ])
      )
      await callQuery(createQueryId, fields)
      setOpen(false)
      router.refresh()
      onCreated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setSubmitting(false)
    }
  }

  const fkColumn = metadata?.columns.find((column) => column.column === fkField)

  // Fail closed, same as the guard itself: no metadata yet, or metadata
  // whose permissions explicitly say this user can't create, means no
  // button - not a disabled one, not an error message, just nothing.
  // "permissions" being entirely absent (an older/uncovered chunk) is
  // NOT treated as "no" - only an explicit "canCreate: false" hides it.
  if (!metadata || metadata.permissions?.canCreate === false) {
    return null
  }

  // A column the server is going to override/drop regardless of what's
  // sent (see its own actionBeforeSetValue, e.g. "createdAt") has
  // nothing useful for this dialog to collect - showing an input for it
  // would just be lying about what the user's input will do.
  const visibleColumns = orderColumns(
    metadata.columns.filter((column) => !column.ignoreInCreate),
    (column) => column.column
  )

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger render={<Button size="sm" />}>
          <Plus aria-hidden className="size-3.5" />
          Create
        </DialogTrigger>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-md">
          <DialogHeader className="shrink-0">
            <DialogTitle>
              {title ?? (
                <>
                  Create <span className="font-mono">{backendId}</span>
                </>
              )}
            </DialogTitle>
          </DialogHeader>

          <div className="min-h-56 flex-1 overflow-y-auto">
            {visibleColumns.length === 0 && (
              <p className="text-sm text-admin-muted">This resource has no declared fields.</p>
            )}

            {visibleColumns.length > 0 && (
              <div className="flex flex-col gap-3">
                {visibleColumns.map((column) => (
                <div key={column.column} className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-admin-muted">{column.column}</label>
                  {column.keyType === "foreign" && column.backendChunkReference ? (
                    <button
                      type="button"
                      onClick={() => setFkField(column.column)}
                      className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-left text-sm text-admin-text hover:bg-admin-surface-soft"
                    >
                      {values[column.column] ? (
                        <ForeignKeyLabel
                          backendId={column.backendChunkReference}
                          field={column.backendChunkReferenceField ?? "id"}
                          value={values[column.column]}
                        />
                      ) : (
                        `Select from ${column.backendChunkReference}…`
                      )}
                    </button>
                  ) : column.keyType === "primary" ? (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={values[column.column] ?? ""}
                        onChange={(event) => {
                        setValues((v) => ({ ...v, [column.column]: event.target.value }))
                        clearFieldError(column.column)
                      }}
                        className="min-w-0 flex-1 rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"
                      />
                      <button
                        type="button"
                        onClick={() => setValues((v) => ({ ...v, [column.column]: crypto.randomUUID() }))}
                        className="shrink-0 rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-xs font-medium text-admin-text hover:bg-admin-surface-soft"
                      >
                        Generate
                      </button>
                    </div>
                  ) : column.enumValues ? (
                    <select
                      value={values[column.column] ?? ""}
                      onChange={(event) => {
                        setValues((v) => ({ ...v, [column.column]: event.target.value }))
                        clearFieldError(column.column)
                      }}
                      className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"
                    >
                      <option value="">Pick one…</option>
                      {column.enumValues.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  ) : column.dataType === "boolean" ? (
                    <Switch
                      checked={values[column.column] === "true"}
                      onCheckedChange={(checked) =>
                        setValues((v) => ({ ...v, [column.column]: checked ? "true" : "false" }))
                      }
                    />
                  ) : column.dataType === "date" ? (
                    <input
                      type="date"
                      value={values[column.column] ?? ""}
                      onChange={(event) => {
                        setValues((v) => ({ ...v, [column.column]: event.target.value }))
                        clearFieldError(column.column)
                      }}
                      className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"
                    />
                  ) : column.dataType === "time without time zone" || column.dataType === "time with time zone" ? (
                    // No native HTML input carries a UTC offset of its own -
                    // "time with time zone" loses that part here, same
                    // simplification "timestamp with time zone" makes below.
                    <input
                      type="time"
                      step="1"
                      value={values[column.column] ?? ""}
                      onChange={(event) => {
                        setValues((v) => ({ ...v, [column.column]: event.target.value }))
                        clearFieldError(column.column)
                      }}
                      className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"
                    />
                  ) : column.dataType === "timestamp without time zone" || column.dataType === "timestamp with time zone" ? (
                    <input
                      type="datetime-local"
                      step="1"
                      value={values[column.column] ?? ""}
                      onChange={(event) => {
                        setValues((v) => ({ ...v, [column.column]: event.target.value }))
                        clearFieldError(column.column)
                      }}
                      className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"
                    />
                  ) : (
                    // Covers "interval" (free-form "2 days 3 hours" syntax -
                    // no native input fits) and everything else.
                    <input
                      type="text"
                      value={values[column.column] ?? ""}
                      onChange={(event) => {
                        setValues((v) => ({ ...v, [column.column]: event.target.value }))
                        clearFieldError(column.column)
                      }}
                      className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"
                    />
                  )}
                  {fieldErrors[column.column] && (
                    <span className="text-xs text-destructive">{fieldErrors[column.column]}</span>
                  )}
                </div>
                ))}
              </div>
            )}
          </div>

          {error && <p className="shrink-0 text-sm text-destructive">{error}</p>}

          <DialogFooter className="shrink-0">
            <Button variant="outline" type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={submitting} onClick={handleSubmit}>
              {submitting ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {fkColumn?.backendChunkReference && fkColumn.backendChunkReferenceField && (
        <ForeignKeyPickerDialog
          open={fkField !== null}
          onOpenChange={(next) => {
            if (!next) setFkField(null)
          }}
          backendId={fkColumn.backendChunkReference}
          referenceField={fkColumn.backendChunkReferenceField}
          value={values[fkColumn.column] || undefined}
          onSelect={(value) => {
            setValues((v) => ({ ...v, [fkColumn.column]: value }))
            setFkField(null)
          }}
        />
      )}
    </>
  )
}
