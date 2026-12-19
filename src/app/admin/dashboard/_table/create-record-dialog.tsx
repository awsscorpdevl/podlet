"use client"

import { useState } from "react"
import { useTableRefresh } from "./table-refresh"
import { useQuery } from "@tanstack/react-query"
import { ArrowLeft, Plus } from "lucide-react"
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
import { FULL_SCREEN_ON_PHONE } from "@/components/mobile-dialog"
import {
  checkFieldRules,
  fetchFieldRules,
  fetchFormMetadata,
  orderColumns,
  type ChunkColumnMetadata,
} from "./chunk-metadata"
import { callQuery } from "@/lib/query/client"
import { ForeignKeyPickerDialog } from "./foreign-key-picker-dialog"
import { ImageInput } from "./image-input"
import { isImageColumn } from "@/lib/format-cell-value"
import { ForeignKeyLabel, useCopiedValues, type CopiedField } from "./foreign-key-label"
import { ExistingRowPicker, type PickExistingConfig } from "./existing-row-picker"

export type { PickExistingConfig } from "./existing-row-picker"
export type { CopiedField } from "./foreign-key-label"

// "Create" button -> a dialog with one field per column in this
// chunk's own declared metadata. A foreign key column doesn't get a
// text input - it gets a button that opens ForeignKeyPickerDialog (a
// second, stacked dialog browsing the REFERENCED chunk's own table);
// picking a row there closes it and fills this field with that row's
// own referenced value.
// alsoFrom / queryId: one form over several tables, sent to one query
// that creates them all - e.g. on Enrollments, the student's fields plus
// the course, to enrollments.create-with-details (see fetchFormMetadata).
// pickExisting: the dialog opens on ExistingRowPicker - pick the class,
// then add existing rows of the other table (e.g. students) to it one tap
// each. "New …" there opens the full alsoFrom form, class filled in.
// copied: fields filled from the row a foreign key points at, shown locked
// - e.g. an enrollment's session is the picked class's session.
type Step = "pick" | "new"

export function CreateRecordDialog({
  backendId,
  onCreated,
  alsoFrom = [],
  queryId,
  title,
  pickExisting,
  copied = NO_COPIED,
  hidden = NO_HIDDEN,
}: {
  backendId: string
  onCreated?: () => void
  // Columns left out of the form (and so not sent - the query's default applies).
  hidden?: string[]
  alsoFrom?: string[]
  queryId?: string
  // The dialog's heading, e.g. "New student enrollment" (default: the table).
  title?: string
  pickExisting?: PickExistingConfig
  copied?: CopiedField[]
}) {
  const { refresh } = useTableRefresh()
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<Step>(pickExisting ? "pick" : "new")
  // The class picked in ExistingRowPicker, kept for "New …".
  const [parentId, setParentId] = useState("")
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
    enabled: open && step !== "pick",
  })

  // e.g. { session: "2026-2027" } once a class is picked.
  const copiedValues = useCopiedValues(copied, metadata?.columns ?? [], values)

  // Columns with a default start with it filled in.
  function defaultsOf(columns: ChunkColumnMetadata[] | undefined) {
    return Object.fromEntries(
      (columns ?? [])
        .filter((column) => column.defaultValue !== undefined)
        .map((column) => [column.column, column.defaultValue as string])
    )
  }

  function goTo(next: Step, parent = "") {
    setStep(next)
    setValues({
      ...defaultsOf(metadata?.columns),
      ...(parent && pickExisting ? { [pickExisting.parentField]: parent } : {}),
    })
    setError(null)
    setFieldErrors({})
    setFkField(null)
  }

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setParentId("")
      goTo(pickExisting ? "pick" : "new")
    }
  }

  async function handleSubmit() {
    if (!metadata) return
    const waiting = copied.find((rule) => values[rule.from] && copiedValues[rule.field] === undefined)
    if (waiting) {
      setError(`Still loading ${waiting.field} - try again in a moment.`)
      return
    }
    const filled = { ...values, ...definedOnly(copiedValues) }
    const problems = checkFieldRules(rules ?? {}, filled)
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
        metadata.columns.filter((column) => !hidden.includes(column.column)).map((column) => [
          column.column,
          filled[column.column] ?? (column.dataType === "boolean" ? "false" : ""),
        ])
      )
      await callQuery(createQueryId, fields)
      setOpen(false)
      refresh()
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
    metadata.columns.filter((column) => !column.ignoreInCreate && !hidden.includes(column.column)),
    (column) => column.column
  )

  const heading = step === "pick" ? (pickExisting?.title ?? title) : title

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger render={<Button size="sm" />}>
          <Plus aria-hidden className="size-3.5" />
          Create
        </DialogTrigger>
        <DialogContent
          className={`flex max-h-[85vh] flex-col ${step === "pick" ? `h-[85vh] sm:max-w-xl ${FULL_SCREEN_ON_PHONE}` : "sm:max-w-md"}`}
        >
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2">
              {pickExisting && step !== "pick" && (
                <button
                  type="button"
                  aria-label="Back to the list"
                  onClick={() => goTo("pick", parentId)}
                  className="rounded p-1 text-admin-muted hover:bg-admin-surface-soft hover:text-admin-text"
                >
                  <ArrowLeft aria-hidden className="size-4" />
                </button>
              )}
              {heading ?? (
                <>
                  Create <span className="font-mono">{backendId}</span>
                </>
              )}
            </DialogTitle>
          </DialogHeader>

          {step === "pick" && pickExisting ? (
            <ExistingRowPicker
              config={pickExisting}
              backendId={backendId}
              enabled={open}
              parentId={parentId}
              onParentChange={setParentId}
              onNew={() => goTo("new", parentId)}
              onAdded={() => {
                refresh()
                onCreated?.()
              }}
            />
          ) : (
            <>
              <div className="min-h-56 flex-1 overflow-y-auto">
                {visibleColumns.length === 0 && (
                  <p className="text-sm text-admin-muted">This resource has no declared fields.</p>
                )}

                {visibleColumns.length > 0 && (
                  <div className="flex flex-col gap-3">
                    {visibleColumns.map((column) => {
                      const copy = copied.find((rule) => rule.field === column.column)
                      return (
                      <div key={column.column} className="flex flex-col gap-1">
                        <label className="text-xs font-medium text-admin-muted">{column.column}</label>
                        {copy ? (
                          <CopiedInput
                            value={copiedValues[copy.field]}
                            picked={Boolean(values[copy.from])}
                            from={copy.from}
                          />
                        ) : (
                        <FieldInput
                          column={column}
                          value={values[column.column]}
                          onChange={(value) => {
                            setValues((v) => ({ ...v, [column.column]: value }))
                            clearFieldError(column.column)
                          }}
                          onPickForeignKey={() => setFkField(column.column)}
                        />
                        )}
                        {fieldErrors[column.column] && (
                          <span className="text-xs text-destructive">{fieldErrors[column.column]}</span>
                        )}
                      </div>
                      )
                    })}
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
            </>
          )}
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

const NO_COPIED: CopiedField[] = []
const NO_HIDDEN: string[] = []

const definedOnly = (values: Record<string, string | undefined>) =>
  Object.fromEntries(Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== undefined))

export const INPUT_CLASS =
  "rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"

// A field filled from the picked row (see CopiedField): shown, not typed.
export function CopiedInput({ value, picked, from }: { value: string | undefined; picked: boolean; from: string }) {
  const text = !picked ? "" : value === undefined ? "Loading…" : value
  return (
    <>
      <input
        type="text"
        disabled
        value={text}
        placeholder={`Pick ${from} first`}
        className={`${INPUT_CLASS} cursor-not-allowed opacity-70`}
      />
      <span className="text-xs text-admin-muted">Filled from {from}</span>
    </>
  )
}

// One column's input, by its kind: foreign key (opens a picker), primary
// key (with Generate), enum, boolean, date / time / timestamp, or text.
function FieldInput({
  column,
  value,
  onChange,
  onPickForeignKey,
}: {
  column: ChunkColumnMetadata
  value: string | undefined
  onChange: (value: string) => void
  onPickForeignKey: () => void
}) {
  if (column.keyType === "foreign" && column.backendChunkReference) {
    return (
      <button
        type="button"
        onClick={onPickForeignKey}
        className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-left text-sm text-admin-text hover:bg-admin-surface-soft"
      >
        {value ? (
          <ForeignKeyLabel
            backendId={column.backendChunkReference}
            field={column.backendChunkReferenceField ?? "id"}
            value={value}
          />
        ) : (
          `Select from ${column.backendChunkReference}…`
        )}
      </button>
    )
  }
  if (column.keyType === "primary") {
    return (
      <div className="flex gap-1.5">
        <input
          type="text"
          value={value ?? ""}
          onChange={(event) => onChange(event.target.value)}
          className={`min-w-0 flex-1 ${INPUT_CLASS}`}
        />
        <button
          type="button"
          onClick={() => onChange(crypto.randomUUID())}
          className="shrink-0 rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-xs font-medium text-admin-text hover:bg-admin-surface-soft"
        >
          Generate
        </button>
      </div>
    )
  }
  if (column.enumValues) {
    return (
      <select value={value ?? ""} onChange={(event) => onChange(event.target.value)} className={INPUT_CLASS}>
        <option value="">Pick one…</option>
        {column.enumValues.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    )
  }
  if (isImageColumn(column.column) && column.table) {
    return <ImageInput table={column.table} column={column.column} value={value} onChange={onChange} />
  }
  if (column.dataType === "boolean") {
    return <Switch checked={value === "true"} onCheckedChange={(checked) => onChange(checked ? "true" : "false")} />
  }
  if (column.dataType === "date") {
    return <input type="date" value={value ?? ""} onChange={(event) => onChange(event.target.value)} className={INPUT_CLASS} />
  }
  if (column.dataType === "time without time zone" || column.dataType === "time with time zone") {
    // No native HTML input carries a UTC offset of its own - "time with
    // time zone" loses that part here, same simplification "timestamp
    // with time zone" makes below.
    return (
      <input type="time" step="1" value={value ?? ""} onChange={(event) => onChange(event.target.value)} className={INPUT_CLASS} />
    )
  }
  if (column.dataType === "timestamp without time zone" || column.dataType === "timestamp with time zone") {
    return (
      <input
        type="datetime-local"
        step="1"
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        className={INPUT_CLASS}
      />
    )
  }
  // Covers "interval" (free-form "2 days 3 hours" syntax - no native
  // input fits) and everything else.
  return <input type="text" value={value ?? ""} onChange={(event) => onChange(event.target.value)} className={INPUT_CLASS} />
}
