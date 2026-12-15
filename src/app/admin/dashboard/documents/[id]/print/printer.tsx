"use client"

import { useState } from "react"
import Link from "next/link"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { ArrowLeft, Pencil, Printer } from "lucide-react"
import { Button } from "@/components/ui/button"
import { INPUT_CLASS } from "../../../table/[backendId]/create-record-dialog"
import { DocumentFace, pxUnit } from "../../document-face"
import { ROWS_PAGE, fetchSourceRows, fetchTemplate, logPrint } from "../../document-data"
import { SHEET_GAP_MM, SHEET_MARGIN_MM, sheetGrid, sourceOf, type DocSource, type DocTemplate } from "../../document-model"

// Print a document: search and tick the rows (e.g. students) to print,
// then "Print" - one copy each, laid out as many to a sheet as fit, in the
// browser's own print window (print, or save as PDF). Each print is
// recorded in DocumentPrints.

export function DocumentPrinter({ id, userId }: { id: string; userId: string }) {
  const { data: template, isPending, error } = useQuery({ queryKey: ["doc-template", id], queryFn: () => fetchTemplate(id) })
  if (isPending) return <p className="text-admin-muted">Loading…</p>
  if (error) return <p className="text-destructive">{error instanceof Error ? error.message : "Failed to load."}</p>
  if (!template) return <p className="text-admin-muted">No document {id}.</p>
  const source = sourceOf(template.sourceQueryId)
  if (!source) return <p className="text-destructive">This document reads from {template.sourceQueryId}, which can&apos;t be printed from here.</p>
  return <PrintPicker template={template} source={source} userId={userId} />
}

function PrintPicker({ template, source, userId }: { template: DocTemplate; source: DocSource; userId: string }) {
  const [search, setSearch] = useState("")
  const [term, setTerm] = useState("")
  // Picked rows, by id, kept even when the search changes.
  const [picked, setPicked] = useState<Map<string, Record<string, unknown>>>(new Map())
  const [printing, setPrinting] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const rowsQuery = useInfiniteQuery({
    queryKey: ["doc-rows", source.queryId, term],
    queryFn: ({ pageParam }) => fetchSourceRows(source, term, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.rows.length, 0)
      return loaded < last.total && last.rows.length === ROWS_PAGE ? loaded : undefined
    },
  })
  const rows = rowsQuery.data?.pages.flatMap((page) => page.rows) ?? []
  const total = rowsQuery.data?.pages[0]?.total ?? 0
  const idOf = (row: Record<string, unknown>) => String(row[source.idColumn] ?? "")

  function toggle(row: Record<string, unknown>) {
    setPicked((current) => {
      const next = new Map(current)
      const key = idOf(row)
      if (next.has(key)) next.delete(key)
      else next.set(key, row)
      return next
    })
  }
  const allShownPicked = rows.length > 0 && rows.every((row) => picked.has(idOf(row)))
  function toggleShown() {
    setPicked((current) => {
      const next = new Map(current)
      for (const row of rows) {
        if (allShownPicked) next.delete(idOf(row))
        else next.set(idOf(row), row)
      }
      return next
    })
  }

  async function print() {
    const chosen = [...picked.values()]
    if (chosen.length === 0) return
    setPrinting(true)
    setMessage(null)
    try {
      await printDocuments(template, chosen)
      await logPrint(template.id, chosen.map(idOf), userId).catch((err) => {
        // The print itself went ahead; only its record failed.
        setMessage({ ok: false, text: `Printed, but not recorded: ${err instanceof Error ? err.message : err}` })
      })
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Print failed" })
    } finally {
      setPrinting(false)
    }
  }

  const grid = sheetGrid(template)
  const perSheet = grid.cols * grid.rows
  const sheets = Math.ceil(picked.size / perSheet)
  const previewScale = Math.min(3, 240 / template.widthMm)
  const firstPicked = picked.values().next().value ?? rows[0] ?? null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" nativeButton={false} render={<Link href="/admin/dashboard/documents" />}>
          <ArrowLeft aria-hidden className="size-4" />
          Documents
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-xl font-bold text-admin-text">Print · {template.name}</h1>
        <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/admin/dashboard/documents/${template.id}`} />}>
          <Pencil aria-hidden className="size-4" />
          Design
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* Row picker */}
        <div className="flex min-w-0 flex-col gap-2">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              setTerm(search)
            }}
          >
            <input
              className={`${INPUT_CLASS} min-w-0 flex-1`}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={`Search ${source.label.toLowerCase()}…`}
            />
            <Button type="submit" size="sm" variant="outline">
              Search
            </Button>
          </form>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-admin-muted">
            <span>
              {total} found{picked.size > 0 ? ` · ${picked.size} picked` : ""}
            </span>
            <div className="flex gap-3">
              {rows.length > 0 && (
                <button type="button" className="underline" onClick={toggleShown}>
                  {allShownPicked ? "Untick shown" : `Tick all ${rows.length} shown`}
                </button>
              )}
              {picked.size > 0 && (
                <button type="button" className="underline" onClick={() => setPicked(new Map())}>
                  Clear picks
                </button>
              )}
            </div>
          </div>

          <ul className="divide-y divide-admin-border overflow-hidden rounded-xl border border-admin-border bg-admin-surface">
            {rowsQuery.isPending && <li className="px-3 py-6 text-center text-admin-muted">Loading…</li>}
            {rowsQuery.error && <li className="px-3 py-6 text-center text-destructive">{String(rowsQuery.error.message)}</li>}
            {!rowsQuery.isPending && rows.length === 0 && <li className="px-3 py-6 text-center text-admin-muted">Nothing matches.</li>}
            {rows.map((row) => {
              const key = idOf(row)
              return (
                <li key={key}>
                  <label className={`flex cursor-pointer items-start gap-3 px-3 py-2.5 ${picked.has(key) ? "bg-admin-primary-soft" : ""}`}>
                    <input type="checkbox" className="mt-1 size-4 accent-admin-primary" checked={picked.has(key)} onChange={() => toggle(row)} />
                    <span className="min-w-0">
                      <span className="block font-medium text-admin-text">{String(row[source.titleColumn] ?? key)}</span>
                      <span className="block truncate text-xs text-admin-muted">
                        {source.detailColumns.map((column) => row[column]).filter((value) => value != null && value !== "").join(" · ")}
                      </span>
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
          {rowsQuery.hasNextPage && (
            <Button variant="outline" size="sm" className="self-center" disabled={rowsQuery.isFetchingNextPage} onClick={() => rowsQuery.fetchNextPage()}>
              {rowsQuery.isFetchingNextPage ? "Loading…" : "Show more"}
            </Button>
          )}
        </div>

        {/* Preview + print */}
        <aside className="flex flex-col gap-3 self-start rounded-xl border border-admin-border bg-admin-surface p-3 lg:sticky lg:top-4">
          <div className="overflow-hidden">
            <DocumentFace template={template} row={firstPicked} unit={pxUnit(previewScale)} />
          </div>
          <p className="text-xs text-admin-muted">
            {grid.sheet ? `${perSheet} per ${grid.sheet.label} (${grid.cols} × ${grid.rows})` : "One per page"}
            {picked.size > 0 ? ` · ${picked.size} copies on ${grid.sheet ? sheets : picked.size} page${(grid.sheet ? sheets : picked.size) === 1 ? "" : "s"}` : ""}
          </p>
          <Button disabled={picked.size === 0 || printing} onClick={print}>
            <Printer aria-hidden className="size-4" />
            {printing ? "Opening print…" : picked.size === 0 ? "Tick rows to print" : `Print ${picked.size}`}
          </Button>
          <p className="text-xs text-admin-muted">In the print window, set margins to “None” and scale to 100% so sizes come out exact.</p>
          {message && <p className={`text-sm ${message.ok ? "text-admin-muted" : "text-destructive"}`}>{message.text}</p>}
        </aside>
      </div>
    </div>
  )
}

// The copies, laid out on sheets, printed from a hidden frame so none of the
// app's own page comes along. Resolves once the print window has opened.
async function printDocuments(template: DocTemplate, rows: Record<string, unknown>[]): Promise<void> {
  const grid = sheetGrid(template)
  const pages: Record<string, unknown>[][] = []
  const perPage = grid.cols * grid.rows
  for (let i = 0; i < rows.length; i += perPage) pages.push(rows.slice(i, i + perPage))

  const pageW = grid.sheet ? grid.sheet.w : template.widthMm
  const pageH = grid.sheet ? grid.sheet.h : template.heightMm
  const pad = grid.sheet ? SHEET_MARGIN_MM : 0
  const sheets = (
    <>
      {pages.map((pageRows, index) => (
        <div
          key={index}
          className="sheet"
          style={{
            width: `${pageW}mm`,
            height: `${pageH}mm`,
            padding: `${pad}mm`,
            boxSizing: "border-box",
            display: "grid",
            gridTemplateColumns: `repeat(${grid.cols}, ${template.widthMm}mm)`,
            gridAutoRows: `${template.heightMm}mm`,
            gap: `${grid.sheet ? SHEET_GAP_MM : 0}mm`,
            alignContent: "start",
          }}
        >
          {pageRows.map((row, i) => (
            <DocumentFace key={i} template={template} row={row} />
          ))}
        </div>
      ))}
    </>
  )
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(template.name)}</title><style>
@page { size: ${pageW}mm ${pageH}mm; margin: 0; }
html, body { margin: 0; padding: 0; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sheet { page-break-after: always; break-after: page; overflow: hidden; }
.sheet:last-child { page-break-after: auto; break-after: auto; }
</style></head><body><div id="sheets"></div></body></html>`

  const frame = document.createElement("iframe")
  frame.setAttribute("aria-hidden", "true")
  Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" })
  document.body.appendChild(frame)
  let root: ReturnType<typeof createRoot> | null = null
  try {
    const win = frame.contentWindow
    const doc = frame.contentDocument
    if (!win || !doc) throw new Error("The browser blocked the print window.")
    doc.open()
    doc.write(html)
    doc.close()
    root = createRoot(doc.getElementById("sheets")!)
    flushSync(() => root!.render(sheets))
    // Photos and logos must have loaded, or they print blank.
    await Promise.all(
      [...doc.images].map((img) =>
        img.complete
          ? null
          : new Promise((resolve) => {
              img.addEventListener("load", resolve, { once: true })
              img.addEventListener("error", resolve, { once: true })
            })
      )
    )
    win.focus()
    win.print()
  } finally {
    // Some browsers return from print() at once, so the frame stays a while.
    setTimeout(() => {
      root?.unmount()
      frame.remove()
    }, 60_000)
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c)
}
