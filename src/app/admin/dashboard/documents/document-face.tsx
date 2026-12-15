import type { CSSProperties } from "react"
import { formatCellValue } from "@/lib/format-cell-value"
import type { DocElement, DocTemplate } from "./document-model"

// One document filled with one row - plain inline styles only, so the very
// same markup draws in the designer (in px, scaled) and in the print window
// (in real mm, with none of the app's CSS).

// A length in mm, as CSS: real mm for print, else px at "scale" px per mm.
export type Unit = (mm: number) => string
export const mmUnit: Unit = (mm) => `${mm}mm`
export const pxUnit =
  (scale: number): Unit =>
  (mm) =>
    `${mm * scale}px`

const PT_IN_MM = 25.4 / 72

/** What a field shows for a row: its value, formatted, after its label. */
export function fieldText(element: DocElement, row: Record<string, unknown> | null): string {
  const raw = element.column && row ? row[element.column] : null
  let value = ""
  if (raw !== null && raw !== undefined && String(raw) !== "") {
    switch (element.format) {
      case "date":
        value = formatCellValue(String(raw).length > 10 ? "timestamp with time zone" : "date", raw)
        break
      case "rupees":
        value = formatCellValue(undefined, raw, "fee")
        break
      case "upper":
        value = String(raw).toUpperCase()
        break
      default:
        value = String(raw)
    }
  }
  return element.text ? `${element.text}: ${value}` : value
}

/** The inside of one element (its box is drawn by whoever places it). */
export function ElementContent({
  element,
  row,
  unit,
  placeholder = false,
}: {
  element: DocElement
  row: Record<string, unknown> | null
  unit: Unit
  // Designer: show where an empty image / field goes.
  placeholder?: boolean
}) {
  const text: CSSProperties = {
    width: "100%",
    height: "100%",
    overflow: "hidden",
    fontSize: unit((element.fontSize ?? 9) * PT_IN_MM),
    fontWeight: element.bold ? 700 : 400,
    textAlign: element.align ?? "left",
    lineHeight: 1.2,
    color: "#111",
    fontFamily: "Arial, Helvetica, sans-serif",
    wordBreak: "break-word",
  }
  if (element.type === "line") {
    return <div style={{ width: "100%", borderTop: `${unit(0.3)} solid #111` }} />
  }
  if (element.type === "image") {
    const src = element.column ? (row?.[element.column] as string | undefined) : element.url
    if (src) {
      // eslint-disable-next-line @next/next/no-img-element -- also used in a bare print window
      return <img src={String(src)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
    }
    return placeholder ? (
      <div style={{ ...text, display: "flex", alignItems: "center", justifyContent: "center", background: "#e5e7eb", color: "#6b7280", textAlign: "center" }}>
        {element.column ? "Photo" : "Image"}
      </div>
    ) : null
  }
  if (element.type === "text") {
    return <div style={text}>{element.text}</div>
  }
  const value = fieldText(element, row)
  return <div style={text}>{value || (placeholder ? `[${element.column}]` : "")}</div>
}

/** A whole document, for printing. */
export function DocumentFace({
  template,
  row,
  unit = mmUnit,
}: {
  template: Pick<DocTemplate, "widthMm" | "heightMm" | "backgroundUrl" | "layout">
  row: Record<string, unknown> | null
  unit?: Unit
}) {
  return (
    <div
      style={{
        position: "relative",
        width: unit(template.widthMm),
        height: unit(template.heightMm),
        overflow: "hidden",
        background: "#fff",
        backgroundImage: template.backgroundUrl ? `url("${template.backgroundUrl}")` : undefined,
        backgroundSize: "cover",
        backgroundPosition: "center",
        boxSizing: "border-box",
        outline: `${unit(0.2)} solid #d1d5db`,
        breakInside: "avoid",
      }}
    >
      {template.layout.map((element) => (
        <div
          key={element.id}
          style={{
            position: "absolute",
            left: unit(element.x),
            top: unit(element.y),
            width: unit(element.w),
            height: element.type === "line" ? "auto" : unit(element.h),
          }}
        >
          <ElementContent element={element} row={row} unit={unit} />
        </div>
      ))}
    </div>
  )
}
