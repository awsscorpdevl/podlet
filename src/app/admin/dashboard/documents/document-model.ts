// Documents (ID cards, certificates, receipts...): a template is a page size
// plus "layout", the boxes placed on it, saved in DocumentTemplates. Printing
// fills one copy per picked row of the template's source and lays the
// copies out on sheets of paper. Every size and position is in millimetres,
// so what prints is exactly what was designed.

export type ElementType = "field" | "text" | "image" | "line"
export type ElementFormat = "none" | "date" | "rupees" | "upper"

export interface DocElement {
  id: string
  type: ElementType
  // field / image: the row's column it shows (image: or a fixed "url").
  column?: string
  // text: the words; field: an optional label shown before the value.
  text?: string
  url?: string
  x: number
  y: number
  w: number
  h: number
  // Points, like a word processor.
  fontSize?: number
  bold?: boolean
  align?: "left" | "center" | "right"
  format?: ElementFormat
}

export interface DocTemplate {
  id: string
  name: string
  kind: string
  sourceQueryId: string
  widthMm: number
  heightMm: number
  sheet: string
  backgroundUrl: string
  layout: DocElement[]
  isActive: boolean
}

// Where a document's rows come from - the same queries the table pages use.
export interface DocSource {
  queryId: string
  label: string
  alias: string
  idColumn: string
  // What the print page lists each row by.
  titleColumn: string
  detailColumns: string[]
  searchColumns: string[]
}

export const DOCUMENT_SOURCES: DocSource[] = [
  {
    queryId: "enrollments.get-with-details",
    label: "Enrollments (student + class)",
    alias: "D",
    idColumn: "id",
    titleColumn: "studentName",
    detailColumns: ["fatherName", "className", "session"],
    searchColumns: ["studentName", "fatherName", "motherName", "scholarNumber", "className", "classCode", "session"],
  },
  {
    queryId: "students.get",
    label: "Students",
    alias: "S",
    idColumn: "id",
    titleColumn: "studentName",
    detailColumns: ["fatherName", "scholarNumber"],
    searchColumns: ["studentName", "fatherName", "motherName", "scholarNumber"],
  },
  {
    queryId: "courses.get",
    label: "Courses",
    alias: "C",
    idColumn: "id",
    titleColumn: "className",
    detailColumns: ["code", "session"],
    searchColumns: ["className", "code", "session"],
  },
]

export const sourceOf = (queryId: string) => DOCUMENT_SOURCES.find((source) => source.queryId === queryId)

export const KINDS: { value: string; label: string }[] = [
  { value: "ID_CARD", label: "ID card" },
  { value: "CERTIFICATE", label: "Certificate" },
  { value: "FEE_RECEIPT", label: "Fee receipt" },
  { value: "OTHER", label: "Other" },
]
export const kindLabel = (kind: string) => KINDS.find((k) => k.value === kind)?.label ?? kind

// Ready sizes for a new document (millimetres).
export const SIZES: { label: string; w: number; h: number; sheet: string }[] = [
  { label: "ID card, landscape (85.6 × 54)", w: 85.6, h: 54, sheet: "A4" },
  { label: "ID card, portrait (54 × 85.6)", w: 54, h: 85.6, sheet: "A4" },
  { label: "A5 portrait (148 × 210)", w: 148, h: 210, sheet: "A4" },
  { label: "A5 landscape (210 × 148)", w: 210, h: 148, sheet: "A4" },
  { label: "A4 portrait (210 × 297)", w: 210, h: 297, sheet: "NONE" },
  { label: "A4 landscape (297 × 210)", w: 297, h: 210, sheet: "NONE" },
]

// The paper sheets documents are printed on; NONE = one document a page, the page its own size.
export const SHEETS: Record<string, { label: string; w: number; h: number } | null> = {
  A4: { label: "A4 sheet", w: 210, h: 297 },
  A5: { label: "A5 sheet", w: 148, h: 210 },
  LETTER: { label: "Letter sheet", w: 215.9, h: 279.4 },
  NONE: null,
}

export const SHEET_MARGIN_MM = 8
export const SHEET_GAP_MM = 4

/** How many documents fit on one sheet (columns × rows), at least 1 × 1. */
export function sheetGrid(template: Pick<DocTemplate, "widthMm" | "heightMm" | "sheet">) {
  const sheet = SHEETS[template.sheet]
  if (!sheet) return { cols: 1, rows: 1, sheet: null }
  const fit = (room: number, size: number) =>
    Math.max(1, Math.floor((room - 2 * SHEET_MARGIN_MM + SHEET_GAP_MM) / (size + SHEET_GAP_MM)))
  return { cols: fit(sheet.w, template.widthMm), rows: fit(sheet.h, template.heightMm), sheet }
}

/** A row from a query reply, read back as a template. */
export function toTemplate(row: Record<string, unknown>): DocTemplate {
  let layout = row.layout
  if (typeof layout === "string") {
    try {
      layout = JSON.parse(layout)
    } catch {
      layout = []
    }
  }
  return {
    id: String(row.id ?? ""),
    name: String(row.name ?? ""),
    kind: String(row.kind ?? "OTHER"),
    sourceQueryId: String(row.sourceQueryId ?? ""),
    widthMm: Number(row.widthMm) || 85.6,
    heightMm: Number(row.heightMm) || 54,
    sheet: String(row.sheet ?? "A4"),
    backgroundUrl: String(row.backgroundUrl ?? ""),
    layout: Array.isArray(layout) ? (layout as DocElement[]) : [],
    isActive: row.isActive !== false && row.isActive !== "false",
  }
}

export const newElementId = () => `el${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
