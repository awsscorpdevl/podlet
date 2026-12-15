"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { FilePlus2, Pencil, Printer } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { INPUT_CLASS } from "../table/[backendId]/create-record-dialog"
import { createTemplate, fetchTemplates, setTemplateActive } from "./document-data"
import { DOCUMENT_SOURCES, KINDS, SIZES, kindLabel, sourceOf } from "./document-model"

// Every document template as a card - Design / Print - plus "New document".
export function DocumentsList({ userId }: { userId: string }) {
  const queryClient = useQueryClient()
  const { data: templates, isPending, error } = useQuery({ queryKey: ["doc-templates"], queryFn: fetchTemplates })
  const [showHidden, setShowHidden] = useState(false)
  const shown = (templates ?? []).filter((template) => showHidden || template.isActive)
  const hiddenCount = (templates ?? []).filter((template) => !template.isActive).length

  async function toggleActive(id: string, isActive: boolean) {
    await setTemplateActive(id, isActive)
    await queryClient.invalidateQueries({ queryKey: ["doc-templates"] })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-admin-muted">Design a document once, then print it for any students or classes you pick.</p>
        <NewDocumentDialog userId={userId} />
      </div>

      {isPending && <p className="text-admin-muted">Loading…</p>}
      {error && <p className="text-destructive">{error instanceof Error ? error.message : "Failed to load."}</p>}
      {templates && shown.length === 0 && <p className="text-admin-muted">No documents yet. Tap “New document” to make the first one.</p>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((template) => (
          <div key={template.id} className="flex flex-col gap-3 rounded-xl border border-admin-border bg-admin-surface p-4">
            <div>
              <div className="font-semibold text-admin-text">{template.name}</div>
              <div className="text-sm text-admin-muted">
                {kindLabel(template.kind)} · {template.widthMm} × {template.heightMm} mm · {template.layout.length} boxes
              </div>
              <div className="text-xs text-admin-muted">From {sourceOf(template.sourceQueryId)?.label ?? template.sourceQueryId}</div>
              {!template.isActive && <div className="mt-1 text-xs font-medium text-destructive">Hidden</div>}
            </div>
            <div className="mt-auto flex flex-wrap gap-2">
              <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/admin/dashboard/documents/${template.id}`} />}>
                <Pencil aria-hidden className="size-3.5" />
                Design
              </Button>
              <Button size="sm" nativeButton={false} render={<Link href={`/admin/dashboard/documents/${template.id}/print`} />}>
                <Printer aria-hidden className="size-3.5" />
                Print
              </Button>
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => toggleActive(template.id, !template.isActive)}>
                {template.isActive ? "Hide" : "Show again"}
              </Button>
            </div>
          </div>
        ))}
      </div>

      {hiddenCount > 0 && (
        <button type="button" className="self-start text-sm text-admin-muted underline" onClick={() => setShowHidden((v) => !v)}>
          {showHidden ? "Leave out hidden documents" : `Show ${hiddenCount} hidden`}
        </button>
      )}
    </div>
  )
}

function NewDocumentDialog({ userId }: { userId: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [kind, setKind] = useState("ID_CARD")
  const [sourceQueryId, setSourceQueryId] = useState(DOCUMENT_SOURCES[0].queryId)
  const [size, setSize] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function create() {
    if (!name.trim()) {
      setError("Give it a name.")
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const preset = SIZES[size]
      const id = await createTemplate({
        name: name.trim(),
        kind,
        sourceQueryId,
        widthMm: preset.w,
        heightMm: preset.h,
        sheet: preset.sheet,
        createdBy: userId,
      })
      if (!id) throw new Error("Created, but no id came back - reload the page.")
      router.push(`/admin/dashboard/documents/${id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
      setSubmitting(false)
    }
  }

  const label = "flex flex-col gap-1 text-sm"
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" />}>
        <FilePlus2 aria-hidden className="size-4" />
        New document
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New document</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <label className={label}>
            <span className="text-admin-muted">Name</span>
            <input className={INPUT_CLASS} value={name} onChange={(e) => setName(e.target.value)} placeholder="Student ID card 2026-27" />
          </label>
          <label className={label}>
            <span className="text-admin-muted">Kind</span>
            <select className={INPUT_CLASS} value={kind} onChange={(e) => setKind(e.target.value)}>
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            <span className="text-admin-muted">Data from</span>
            <select className={INPUT_CLASS} value={sourceQueryId} onChange={(e) => setSourceQueryId(e.target.value)}>
              {DOCUMENT_SOURCES.map((source) => (
                <option key={source.queryId} value={source.queryId}>
                  {source.label}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            <span className="text-admin-muted">Size (mm)</span>
            <select className={INPUT_CLASS} value={size} onChange={(e) => setSize(Number(e.target.value))}>
              {SIZES.map((preset, index) => (
                <option key={preset.label} value={index}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" type="button" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={submitting} onClick={create}>
            {submitting ? "Creating…" : "Create and design"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
