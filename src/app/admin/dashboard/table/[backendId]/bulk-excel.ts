import type { CellValue } from "exceljs"

// Excel side of BulkCreateDialog - building the downloadable template and
// turning an uploaded sheet back into rows. "exceljs" is imported lazily
// (only once someone actually downloads or uploads) so the table page's
// own bundle doesn't carry it.

const HEADER_ROW = 1

async function loadExcelJs() {
  return (await import("exceljs")).default
}

// One header row, in exactly the order "columns" lists them (the
// resource's own bulk-create itemFields) - parseBulkSheet checks an
// uploaded sheet against this same list, so the template is the contract.
export async function downloadBulkTemplate(backendId: string, columns: string[]): Promise<void> {
  const ExcelJS = await loadExcelJs()
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(backendId.slice(0, 31))
  sheet.columns = columns.map((column) => ({ header: column, key: column, width: Math.max(16, column.length + 4) }))
  sheet.getRow(HEADER_ROW).font = { bold: true }
  sheet.views = [{ state: "frozen", ySplit: HEADER_ROW }]

  const buffer = await workbook.xlsx.writeBuffer()
  const url = URL.createObjectURL(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
  )
  const link = document.createElement("a")
  link.href = url
  link.download = `${backendId}-template.xlsx`
  link.click()
  URL.revokeObjectURL(url)
}

// Every value shape exceljs can hand back for a cell, flattened to the
// plain string the guard's own "TEXT" itemFields expect. A date becomes
// its ISO form; a formula contributes its last computed result.
function cellToString(value: CellValue): string {
  if (value === null || value === undefined) {
    return ""
  }
  if (value instanceof Date) {
    return value.toISOString()
  }
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((part) => part.text).join("").trim()
    if ("hyperlink" in value) return String(value.text ?? "").trim()
    if ("formula" in value || "sharedFormula" in value) return cellToString((value.result ?? null) as CellValue)
    if ("error" in value) return ""
  }
  return String(value).trim()
}

// Reads the first sheet of an uploaded .xlsx into one object per data row,
// keyed by "columns". Throws (with a message meant for the user) if the
// header row isn't exactly the template's - same names, same order, no
// extras - or if there are no rows / more than "maxItems". A row with
// every cell empty is skipped; an empty cell inside a row is left out of
// that row's object, so the server reports it as "required".
// "sheetRowNumbers[i]" is rows[i]'s own row number in Excel (skipped
// blank rows shift the two apart), for pointing an error at the right line.
export interface ParsedBulkSheet {
  rows: Record<string, string>[]
  sheetRowNumbers: number[]
}

export async function parseBulkSheet(file: File, columns: string[], maxItems: number): Promise<ParsedBulkSheet> {
  const ExcelJS = await loadExcelJs()
  const workbook = new ExcelJS.Workbook()
  try {
    await workbook.xlsx.load(await file.arrayBuffer())
  } catch {
    throw new Error("Couldn't read this file - upload the .xlsx template.")
  }
  const sheet = workbook.worksheets[0]
  if (!sheet) {
    throw new Error("The file has no sheets.")
  }

  const headerRow = sheet.getRow(HEADER_ROW)
  const lastHeaderCell = Math.max(headerRow.cellCount, columns.length)
  const found = Array.from({ length: lastHeaderCell }, (_, index) => cellToString(headerRow.getCell(index + 1).value))
  while (found.length > columns.length && found[found.length - 1] === "") {
    found.pop()
  }
  const headersMatch = found.length === columns.length && columns.every((column, index) => found[index] === column)
  if (!headersMatch) {
    throw new Error(
      `The header row doesn't match the template. Expected: ${columns.join(", ")}. Found: ${found.filter(Boolean).join(", ") || "(empty)"}.`
    )
  }

  const rows: Record<string, string>[] = []
  const sheetRowNumbers: number[] = []
  for (let rowNumber = HEADER_ROW + 1; rowNumber <= sheet.rowCount; rowNumber++) {
    const sheetRow = sheet.getRow(rowNumber)
    const row: Record<string, string> = {}
    columns.forEach((column, index) => {
      const value = cellToString(sheetRow.getCell(index + 1).value)
      if (value !== "") {
        row[column] = value
      }
    })
    if (Object.keys(row).length > 0) {
      rows.push(row)
      sheetRowNumbers.push(rowNumber)
    }
  }

  if (rows.length === 0) {
    throw new Error("The sheet has no data rows under the header.")
  }
  if (rows.length > maxItems) {
    throw new Error(`The sheet has ${rows.length} rows - the limit is ${maxItems} per upload.`)
  }
  return { rows, sheetRowNumbers }
}
