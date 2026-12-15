"use client"

import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { DocumentFace } from "./document-face"
import { SHEET_GAP_MM, SHEET_MARGIN_MM, sheetGrid, type DocTemplate } from "./document-model"

// The copies, laid out on sheets, printed from a hidden frame so none of the
// app's own page comes along. Resolves once the print window has opened.
export async function printDocuments(template: DocTemplate, rows: Record<string, unknown>[]): Promise<void> {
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
