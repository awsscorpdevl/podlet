"use client"

import { useCallback, useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import { ArrowLeft, Copy, ImageIcon, Minus, Printer, Trash2, Type } from "lucide-react"
import { Button } from "@/components/ui/button"
import { isImageColumn } from "@/lib/format-cell-value"
import { INPUT_CLASS } from "@/app/admin/dashboard/_table/create-record-dialog"
import { ImageInput } from "@/app/admin/dashboard/_table/image-input"
import { columnLabel } from "@/app/admin/dashboard/_table/main-table"
import { ElementContent, pxUnit } from "../document-face"
import { cleanupImages, fetchSourceSample, fetchTemplate, imagesOf, saveTemplate } from "../document-data"
import {
  KINDS,
  SHEETS,
  newElementId,
  sheetGrid,
  sourceOf,
  type DocElement,
  type DocTemplate,
  type ElementFormat,
} from "../document-model"
import { printHref } from "../owner-session"

// The document designer: the columns of the document's source as chips on
// the left - drag one onto the page (or tap it) to place it - plus fixed
// text, an image (logo) and a line. On the page, drag a box to move it and
// its corner to resize it; the panel on the right edits the picked box, or
// the document itself when nothing is picked. "Set" saves it all.
// Everything is in mm; the page is drawn scaled to fit, with the source's
// first row filled in so it looks like the real thing.

// Images (logo, background) are uploaded under this table's column.
const UPLOAD_TABLE = "DocumentTemplates"
const UPLOAD_COLUMN = "backgroundUrl"
const DRAG_TYPE = "application/x-doc-element"

const snap = (mm: number) => Math.round(mm * 2) / 2
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max))

export function DocumentDesigner({ id }: { id: string }) {
  const { data: template, isPending, error } = useQuery({ queryKey: ["doc-template", id], queryFn: () => fetchTemplate(id) })
  if (isPending) return <p className="text-admin-muted">Loading…</p>
  if (error) return <p className="text-destructive">{error instanceof Error ? error.message : "Failed to load."}</p>
  if (!template) return <p className="text-admin-muted">No document {id}.</p>
  return <Designer key={template.id} initial={template} />
}

interface Drag {
  id: string
  mode: "move" | "resize"
  startX: number
  startY: number
  from: DocElement
}

function Designer({ initial }: { initial: DocTemplate }) {
  const [doc, setDoc] = useState(initial)
  const [elements, setElements] = useState<DocElement[]>(initial.layout)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const drag = useRef<Drag | null>(null)
  // The images the last saved version used - a save that drops one (a
  // removed logo or background) has it deleted from storage.
  const savedImages = useRef(imagesOf(initial.backgroundUrl, initial.layout))

  const source = sourceOf(doc.sourceQueryId)
  const { data: sample } = useQuery({
    queryKey: ["doc-sample", doc.sourceQueryId],
    queryFn: () => (source ? fetchSourceSample(source) : Promise.resolve({ columns: [], row: null })),
  })
  const columns = (sample?.columns ?? []).filter((column) => !/^(createdAt|updatedAt)$/.test(column))
  const row = sample?.row ?? null

  // Scale the page to the room it has: px per mm.
  const [roomWidth, setRoomWidth] = useState(600)
  const observe = useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    const observer = new ResizeObserver(([entry]) => setRoomWidth(entry.contentRect.width))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const scale = clamp((roomWidth - 8) / doc.widthMm, 1, 8)
  const unit = pxUnit(scale)

  const selected = elements.find((element) => element.id === selectedId) ?? null
  const grid = sheetGrid(doc)

  function changed() {
    setDirty(true)
    setMessage(null)
  }
  function patchElement(id: string, patch: Partial<DocElement>) {
    setElements((current) => current.map((element) => (element.id === id ? { ...element, ...patch } : element)))
    changed()
  }
  function patchDoc(patch: Partial<DocTemplate>) {
    setDoc((current) => ({ ...current, ...patch }))
    changed()
  }

  // A new box of this kind, at (x, y) mm (default: near the top-left).
  function addElement(kind: { type: DocElement["type"]; column?: string }, at?: { x: number; y: number }) {
    const isPhoto = kind.type === "image"
    const w = kind.type === "line" ? doc.widthMm - 8 : isPhoto ? 20 : kind.type === "text" ? 40 : Math.min(50, doc.widthMm - 8)
    const h = kind.type === "line" ? 1 : isPhoto ? 25 : 6
    const offset = (elements.length % 8) * 3
    const x = snap(clamp(at?.x ?? 4 + offset, 0, doc.widthMm - w))
    const y = snap(clamp(at?.y ?? 4 + offset, 0, doc.heightMm - h))
    const element: DocElement = {
      id: newElementId(),
      type: kind.type,
      ...(kind.column ? { column: kind.column } : {}),
      // Just the value - most designs print their own labels (e.g. on the background).
      ...(kind.type === "field" ? { format: "none" as ElementFormat } : {}),
      ...(kind.type === "text" ? { text: "Text" } : {}),
      x,
      y,
      w,
      h,
      fontSize: 9,
      align: "left",
    }
    setElements((current) => [...current, element])
    setSelectedId(element.id)
    changed()
  }
  const chipKind = (column: string) => ({ type: isImageColumn(column) ? ("image" as const) : ("field" as const), column })

  function onDrop(event: DragEvent<HTMLDivElement>) {
    const raw = event.dataTransfer.getData(DRAG_TYPE)
    if (!raw) return
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    addElement(JSON.parse(raw), { x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale })
  }

  function startDrag(event: PointerEvent<HTMLElement>, element: DocElement, mode: Drag["mode"]) {
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: element.id, mode, startX: event.clientX, startY: event.clientY, from: element }
    setSelectedId(element.id)
  }
  function onDragMove(event: PointerEvent<HTMLElement>) {
    const current = drag.current
    if (!current) return
    const dx = (event.clientX - current.startX) / scale
    const dy = (event.clientY - current.startY) / scale
    const from = current.from
    if (current.mode === "move") {
      patchElement(current.id, {
        x: snap(clamp(from.x + dx, 0, doc.widthMm - from.w)),
        y: snap(clamp(from.y + dy, 0, doc.heightMm - from.h)),
      })
    } else {
      patchElement(current.id, {
        w: snap(clamp(from.w + dx, 2, doc.widthMm - from.x)),
        h: from.type === "line" ? from.h : snap(clamp(from.h + dy, 2, doc.heightMm - from.y)),
      })
    }
  }
  function endDrag() {
    drag.current = null
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!selected || event.target !== event.currentTarget) return
    const step = event.shiftKey ? 5 : 0.5
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (moves[event.key]) {
      event.preventDefault()
      const [dx, dy] = moves[event.key]
      patchElement(selected.id, {
        x: snap(clamp(selected.x + dx, 0, doc.widthMm - selected.w)),
        y: snap(clamp(selected.y + dy, 0, doc.heightMm - selected.h)),
      })
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault()
      removeSelected()
    }
  }
  function removeSelected() {
    if (!selected) return
    setElements((current) => current.filter((element) => element.id !== selected.id))
    setSelectedId(null)
    changed()
  }
  function duplicateSelected() {
    if (!selected) return
    const copy = { ...selected, id: newElementId(), x: snap(clamp(selected.x + 3, 0, doc.widthMm - selected.w)), y: snap(clamp(selected.y + 3, 0, doc.heightMm - selected.h)) }
    setElements((current) => [...current, copy])
    setSelectedId(copy.id)
    changed()
  }

  // Saves the document as given (the latest edits, or an upload's result).
  async function persist(nextDoc: DocTemplate, nextElements: DocElement[]) {
    setSaving(true)
    setMessage(null)
    try {
      await saveTemplate(nextDoc, nextElements)
      const nowUsed = imagesOf(nextDoc.backgroundUrl, nextElements)
      const dropped = [...savedImages.current].filter((url) => !nowUsed.has(url))
      savedImages.current = nowUsed
      // Best effort: a file left behind is only wasted space.
      void cleanupImages(dropped).catch(() => {})
      setDirty(false)
      setMessage({ ok: true, text: "Saved." })
    } catch (err) {
      setDirty(true)
      setMessage({ ok: false, text: `Not saved: ${err instanceof Error ? err.message : "save failed"}` })
    } finally {
      setSaving(false)
    }
  }
  const save = () => persist(doc, elements)

  // An uploaded image is in storage already - its link is saved at once,
  // with everything else on the page, so it can't be lost by leaving.
  function uploadedBackground(backgroundUrl: string) {
    const nextDoc = { ...doc, backgroundUrl }
    setDoc(nextDoc)
    void persist(nextDoc, elements)
  }
  function uploadedLogo(id: string, url: string) {
    const nextElements = elements.map((element) => (element.id === id ? { ...element, url } : element))
    setElements(nextElements)
    void persist(doc, nextElements)
  }

  // Leaving with unsaved changes asks first - closing / reloading the tab...
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])
  // ...and the links out of the designer.
  function confirmLeave(event: MouseEvent) {
    if (dirty && !window.confirm("You have changes that aren't saved. Leave without saving? (Tap Cancel, then Set, to keep them.)")) {
      event.preventDefault()
    }
  }

  const chip = "inline-flex cursor-grab items-center gap-1.5 rounded-full border border-admin-border bg-admin-surface px-3 py-1 text-xs text-admin-text hover:border-admin-primary active:cursor-grabbing"
  const paletteItem = (label: string, kind: { type: DocElement["type"]; column?: string }, icon?: React.ReactNode) => (
    <button
      key={`${kind.type}:${kind.column ?? label}`}
      type="button"
      draggable
      onDragStart={(event) => event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(kind))}
      onClick={() => addElement(kind)}
      className={chip}
      title="Drag onto the page, or tap to add"
    >
      {icon}
      {label}
    </button>
  )

  return (
    <div className="flex flex-col gap-4">
      {/* Top bar */}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" nativeButton={false} render={<Link href="/admin/dashboard/documents" onClick={confirmLeave} />}>
          <ArrowLeft aria-hidden className="size-4" />
          Documents
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-xl font-bold text-admin-text">{doc.name || "Untitled"}</h1>
        {message && <span className={`text-sm ${message.ok ? "text-admin-muted" : "text-destructive"}`}>{message.text}</span>}
        {dirty && !message && <span className="text-sm font-medium text-amber-600">Unsaved changes - tap Set</span>}
        <Button size="sm" variant="outline" nativeButton={false} render={<Link href={printHref(doc.id)} onClick={confirmLeave} />}>
          <Printer aria-hidden className="size-4" />
          Print
        </Button>
        <Button size="sm" disabled={saving || !dirty} onClick={save}>
          {saving ? "Saving…" : "Set"}
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)_260px]">
        {/* Palette */}
        <aside className="flex flex-col gap-3 rounded-xl border border-admin-border bg-admin-surface p-3">
          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-admin-muted">Add</div>
            <div className="flex flex-wrap gap-1.5">
              {paletteItem("Text", { type: "text" }, <Type aria-hidden className="size-3" />)}
              {paletteItem("Image / logo", { type: "image" }, <ImageIcon aria-hidden className="size-3" />)}
              {paletteItem("Line", { type: "line" }, <Minus aria-hidden className="size-3" />)}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-admin-muted">
              Columns · {source?.label ?? doc.sourceQueryId}
            </div>
            {!sample && <p className="text-xs text-admin-muted">Loading…</p>}
            {sample && columns.length === 0 && <p className="text-xs text-admin-muted">No rows to read columns from yet.</p>}
            <div className="flex max-h-[50vh] flex-wrap gap-1.5 overflow-y-auto">
              {columns.map((column) => paletteItem(columnLabel(column), chipKind(column)))}
            </div>
          </div>
          <p className="text-xs text-admin-muted">Drag onto the page, or tap to add. Arrow keys nudge the picked box (Shift: 5 mm); Delete removes it.</p>
        </aside>

        {/* The page */}
        <div ref={observe} className="min-w-0">
          <div
            tabIndex={0}
            onKeyDown={onKeyDown}
            onDragOver={(event) => event.preventDefault()}
            onDrop={onDrop}
            onPointerDown={() => setSelectedId(null)}
            className="relative mx-auto touch-none select-none shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-admin-primary"
            style={{
              width: unit(doc.widthMm),
              height: unit(doc.heightMm),
              background: "#fff",
              backgroundImage: doc.backgroundUrl ? `url("${doc.backgroundUrl}")` : undefined,
              backgroundSize: "cover",
              backgroundPosition: "center",
              outline: "1px solid #d1d5db",
            }}
          >
            {elements.map((element) => {
              const isSelected = element.id === selectedId
              return (
                <div
                  key={element.id}
                  onPointerDown={(event) => startDrag(event, element, "move")}
                  onPointerMove={onDragMove}
                  onPointerUp={endDrag}
                  className="absolute cursor-move"
                  style={{
                    left: unit(element.x),
                    top: unit(element.y),
                    width: unit(element.w),
                    height: element.type === "line" ? unit(Math.max(element.h, 2)) : unit(element.h),
                    outline: isSelected ? "2px solid #2563eb" : "1px dashed rgba(37, 99, 235, 0.35)",
                    display: element.type === "line" ? "flex" : undefined,
                    alignItems: element.type === "line" ? "center" : undefined,
                  }}
                >
                  <ElementContent element={element} row={row} unit={unit} placeholder />
                  {isSelected && (
                    <span
                      onPointerDown={(event) => startDrag(event, element, "resize")}
                      onPointerMove={onDragMove}
                      onPointerUp={endDrag}
                      className="absolute -bottom-1.5 -right-1.5 size-3 cursor-se-resize rounded-sm border border-white bg-blue-600"
                      aria-label="Resize"
                    />
                  )}
                </div>
              )
            })}
          </div>
          <p className="mt-2 text-center text-xs text-admin-muted">
            {doc.widthMm} × {doc.heightMm} mm
            {grid.sheet ? ` · ${grid.cols * grid.rows} per ${grid.sheet.label}` : " · one per page"}
            {row ? " · filled with the first row" : ""}
          </p>
        </div>

        {/* Properties */}
        <aside className="flex flex-col gap-3 rounded-xl border border-admin-border bg-admin-surface p-3 text-sm">
          {selected ? (
            <ElementPanel
              element={selected}
              columns={columns}
              onChange={(patch) => patchElement(selected.id, patch)}
              onDuplicate={duplicateSelected}
              onRemove={removeSelected}
              onUploaded={(url) => uploadedLogo(selected.id, url)}
            />
          ) : (
            <DocumentPanel doc={doc} onChange={patchDoc} onUploaded={uploadedBackground} />
          )}
        </aside>
      </div>
    </div>
  )
}

const field = "flex flex-col gap-1"
const fieldLabel = "text-xs text-admin-muted"

function NumberInput({ label, value, onChange, step = 0.5 }: { label: string; value: number; onChange: (value: number) => void; step?: number }) {
  return (
    <label className={field}>
      <span className={fieldLabel}>{label}</span>
      <input
        type="number"
        step={step}
        min={0}
        className={INPUT_CLASS}
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value)
          if (Number.isFinite(next) && next >= 0) onChange(next)
        }}
      />
    </label>
  )
}

function ElementPanel({
  element,
  columns,
  onChange,
  onDuplicate,
  onRemove,
  onUploaded,
}: {
  element: DocElement
  columns: string[]
  onChange: (patch: Partial<DocElement>) => void
  onDuplicate: () => void
  onRemove: () => void
  // A fixed image (logo) was uploaded: saved straight away.
  onUploaded: (url: string) => void
}) {
  const title = { field: "Column", text: "Text", image: "Image", line: "Line" }[element.type]
  const hasText = element.type === "field" || element.type === "text"
  return (
    <>
      <div className="flex items-center justify-between">
        <span className="font-semibold text-admin-text">{title}</span>
        <div className="flex gap-1">
          <Button size="icon-sm" variant="ghost" aria-label="Duplicate" onClick={onDuplicate}>
            <Copy className="size-4" />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={onRemove}>
            <Trash2 className="size-4 text-destructive" />
          </Button>
        </div>
      </div>

      {element.type === "field" && (
        <>
          <label className={field}>
            <span className={fieldLabel}>Column</span>
            <select className={INPUT_CLASS} value={element.column ?? ""} onChange={(e) => onChange({ column: e.target.value })}>
              {columns.map((column) => (
                <option key={column} value={column}>
                  {columnLabel(column)}
                </option>
              ))}
            </select>
          </label>
          <label className={field}>
            <span className={fieldLabel}>Label before it, e.g. “Name” → “Name: Aadesh” (optional)</span>
            <input className={INPUT_CLASS} value={element.text ?? ""} onChange={(e) => onChange({ text: e.target.value })} />
          </label>
          <label className={field}>
            <span className={fieldLabel}>Show as</span>
            <select className={INPUT_CLASS} value={element.format ?? "none"} onChange={(e) => onChange({ format: e.target.value as ElementFormat })}>
              <option value="none">As it is</option>
              <option value="upper">CAPITALS</option>
              <option value="date">Date (05-Jan-2022)</option>
              <option value="rupees">Rupees (₹9,000)</option>
            </select>
          </label>
        </>
      )}

      {element.type === "text" && (
        <label className={field}>
          <span className={fieldLabel}>Words</span>
          <textarea rows={3} className={INPUT_CLASS} value={element.text ?? ""} onChange={(e) => onChange({ text: e.target.value })} />
        </label>
      )}

      {element.type === "image" && (
        <>
          <label className={field}>
            <span className={fieldLabel}>Shows</span>
            <select
              className={INPUT_CLASS}
              value={element.column ?? ""}
              onChange={(e) => onChange(e.target.value ? { column: e.target.value } : { column: undefined })}
            >
              <option value="">The same image on every copy (logo)</option>
              {columns.filter(isImageColumn).map((column) => (
                <option key={column} value={column}>
                  Each row&apos;s {columnLabel(column).toLowerCase()}
                </option>
              ))}
            </select>
          </label>
          {!element.column && (
            <ImageInput table={UPLOAD_TABLE} column={UPLOAD_COLUMN} value={element.url} onChange={onUploaded} />
          )}
        </>
      )}

      {hasText && (
        <div className="grid grid-cols-2 gap-2">
          <NumberInput label="Font size (pt)" value={element.fontSize ?? 9} step={1} onChange={(fontSize) => onChange({ fontSize })} />
          <label className={field}>
            <span className={fieldLabel}>Align</span>
            <select className={INPUT_CLASS} value={element.align ?? "left"} onChange={(e) => onChange({ align: e.target.value as DocElement["align"] })}>
              <option value="left">Left</option>
              <option value="center">Centre</option>
              <option value="right">Right</option>
            </select>
          </label>
          <label className="col-span-2 flex items-center gap-2">
            <input type="checkbox" checked={Boolean(element.bold)} onChange={(e) => onChange({ bold: e.target.checked })} />
            <span>Bold</span>
          </label>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <NumberInput label="Left (mm)" value={element.x} onChange={(x) => onChange({ x })} />
        <NumberInput label="Top (mm)" value={element.y} onChange={(y) => onChange({ y })} />
        <NumberInput label="Width (mm)" value={element.w} onChange={(w) => onChange({ w })} />
        {element.type !== "line" && <NumberInput label="Height (mm)" value={element.h} onChange={(h) => onChange({ h })} />}
      </div>
    </>
  )
}

function DocumentPanel({
  doc,
  onChange,
  onUploaded,
}: {
  doc: DocTemplate
  onChange: (patch: Partial<DocTemplate>) => void
  // A background was uploaded: saved straight away.
  onUploaded: (url: string) => void
}) {
  return (
    <>
      <span className="font-semibold text-admin-text">Document</span>
      <p className="text-xs text-admin-muted">Tap a box on the page to change it.</p>
      <label className={field}>
        <span className={fieldLabel}>Name</span>
        <input className={INPUT_CLASS} value={doc.name} onChange={(e) => onChange({ name: e.target.value })} />
      </label>
      <label className={field}>
        <span className={fieldLabel}>Kind</span>
        <select className={INPUT_CLASS} value={doc.kind} onChange={(e) => onChange({ kind: e.target.value })}>
          {KINDS.map((kind) => (
            <option key={kind.value} value={kind.value}>
              {kind.label}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <NumberInput label="Width (mm)" value={doc.widthMm} onChange={(widthMm) => widthMm >= 10 && onChange({ widthMm })} />
        <NumberInput label="Height (mm)" value={doc.heightMm} onChange={(heightMm) => heightMm >= 10 && onChange({ heightMm })} />
      </div>
      <label className={field}>
        <span className={fieldLabel}>Printed on</span>
        <select className={INPUT_CLASS} value={doc.sheet} onChange={(e) => onChange({ sheet: e.target.value })}>
          {Object.entries(SHEETS).map(([value, sheet]) => (
            <option key={value} value={value}>
              {sheet ? `${sheet.label}, as many as fit` : "One per page (page is its own size)"}
            </option>
          ))}
        </select>
      </label>
      <div className={field}>
        <span className={fieldLabel}>Background image</span>
        <ImageInput table={UPLOAD_TABLE} column={UPLOAD_COLUMN} value={doc.backgroundUrl || undefined} onChange={onUploaded} />
        {doc.backgroundUrl && (
          <button type="button" className="self-start text-xs text-admin-muted underline" onClick={() => onChange({ backgroundUrl: "" })}>
            Remove background
          </button>
        )}
      </div>
    </>
  )
}
