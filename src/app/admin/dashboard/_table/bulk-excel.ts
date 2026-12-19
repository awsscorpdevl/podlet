import type { CellValue } from "exceljs"

// Excel side of BulkCreateDialog - building the downloadable template and
// turning an uploaded sheet back into rows. "exceljs" is imported lazily
// (only once someone actually downloads or uploads) so the table page's
// own bundle doesn't carry it.

const HEADER_ROW = 1

async function loadExcelJs() {
  return (await import("exceljs")).default
}

// column -> its Postgres data type (the chunk's own metadata.columns
// dataType, e.g. "date", "timestamp with time zone") - only date/time
// columns get special handling below; anything absent is plain text.
export type ColumnDataTypes = Record<string, string>

// column -> an enum column's allowed values (e.g. gender: Male, Female).
// The template gives such a column a pick-list; the parser refuses any
// other value.
export type ColumnEnumValues = Record<string, string[]>

const LISTS_SHEET = "Lists"
// How many rows below the header get the pick-list (Excel data validation
// is per cell range).
const VALIDATED_ROWS = 2000

function columnLetter(index: number): string {
  let letters = ""
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters
  }
  return letters
}

function isDateColumn(dataType: string | undefined): boolean {
  return dataType === "date"
}

function isTimestampColumn(dataType: string | undefined): boolean {
  return dataType === "timestamp with time zone" || dataType === "timestamp without time zone"
}

// One header row, in exactly the order "columns" lists them (the
// resource's own bulk-create itemFields) - parseBulkSheet checks an
// uploaded sheet against this same list, so the template is the contract.
// Date/timestamp columns are pre-formatted day-first, so a date typed into
// the template is stored by Excel as a real date, not text.
export async function downloadBulkTemplate(
  backendId: string,
  columns: string[],
  dataTypes: ColumnDataTypes = {},
  enumValues: ColumnEnumValues = {}
): Promise<void> {
  const buffer = await buildBulkTemplate(backendId, columns, dataTypes, enumValues)
  const url = URL.createObjectURL(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
  )
  const link = document.createElement("a")
  link.href = url
  link.download = `${backendId}-template.xlsx`
  link.click()
  URL.revokeObjectURL(url)
}

/** The template workbook itself, as .xlsx bytes. */
export async function buildBulkTemplate(
  backendId: string,
  columns: string[],
  dataTypes: ColumnDataTypes = {},
  enumValues: ColumnEnumValues = {}
): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcelJs()
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(backendId.slice(0, 31))
  sheet.columns = columns.map((column) => ({
    header: column,
    key: column,
    width: Math.max(16, column.length + 4, ...(enumValues[column] ?? []).map((value) => value.length + 4)),
    ...(isDateColumn(dataTypes[column]) ? { style: { numFmt: "dd-mm-yyyy" } } : {}),
    ...(isTimestampColumn(dataTypes[column]) ? { style: { numFmt: "dd-mm-yyyy hh:mm" } } : {}),
  }))
  sheet.getRow(HEADER_ROW).font = { bold: true }
  sheet.views = [{ state: "frozen", ySplit: HEADER_ROW }]

  // Enum columns get a pick-list. The values live on a hidden "Lists" sheet
  // (one column each) rather than inline, so commas or long lists can't
  // break it.
  const enumColumns = columns.filter((column) => enumValues[column]?.length)
  if (enumColumns.length > 0) {
    const lists = workbook.addWorksheet(LISTS_SHEET, { state: "hidden" })
    enumColumns.forEach((column, listIndex) => {
      const letter = columnLetter(listIndex)
      lists.getCell(`${letter}1`).value = column
      enumValues[column].forEach((value, i) => {
        lists.getCell(`${letter}${i + 2}`).value = value
      })
      const range = `${LISTS_SHEET}!$${letter}$2:$${letter}$${enumValues[column].length + 1}`
      const sheetColumn = columnLetter(columns.indexOf(column))
      for (let row = HEADER_ROW + 1; row <= HEADER_ROW + VALIDATED_ROWS; row++) {
        sheet.getCell(`${sheetColumn}${row}`).dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: [range],
          showErrorMessage: true,
          errorStyle: "stop",
          errorTitle: column,
          error: `Pick one of: ${enumValues[column].join(", ")}`,
        }
      }
    })
  }

  return (await workbook.xlsx.writeBuffer()) as ArrayBuffer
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

const pad2 = (value: number) => String(value).padStart(2, "0")

// A real calendar date (rejects e.g. 31-02-2022), checked by round-tripping
// through Date.UTC rather than trusting the numbers on their own.
function isRealDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

const ISO_DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/
const DAY_FIRST_DATE = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/

// A date/timestamp cell's value, rewritten as ISO ("2022-01-26", or
// "2022-01-26T10:30:00" for a timestamp) - the one format Postgres reads
// the same way regardless of its own DateStyle setting. Accepts a real
// Excel date cell (already ISO by now, see cellToString), ISO text, or
// day-first text with "-", "/" or "." (26-01-2022, 26/01/2022) - never
// month-first, so "02-01-2022" is always 2 January. null if it isn't a
// real date in any of those shapes.
function normalizeDateValue(raw: string, dateOnly: boolean): string | null {
  const iso = raw.match(ISO_DATE)
  const dayFirst = iso ? null : raw.match(DAY_FIRST_DATE)
  const match = iso ?? dayFirst
  if (!match) {
    return null
  }
  const [year, month, day] = iso
    ? [Number(match[1]), Number(match[2]), Number(match[3])]
    : [Number(match[3]), Number(match[2]), Number(match[1])]
  if (!isRealDate(year, month, day)) {
    return null
  }
  const datePart = `${year}-${pad2(month)}-${pad2(day)}`
  if (dateOnly) {
    return datePart
  }
  // A real Excel date cell (or ISO text with its own offset) is kept as
  // the exact instant it already names.
  if (iso && iso[7]) {
    return raw
  }
  const [hour, minute, second] = [Number(match[4] ?? 0), Number(match[5] ?? 0), Number(match[6] ?? 0)]
  if (hour > 23 || minute > 59 || second > 59) {
    return null
  }
  return `${datePart}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}`
}

// Reads the first sheet of an uploaded .xlsx into one object per data row,
// keyed by "columns". Throws (with a message meant for the user) if the
// header row isn't exactly the template's - same names, same order, no
// extras - or if there are no rows / more than "maxItems". A row with
// every cell empty is skipped; an empty cell inside a row is left out of
// that row's object, so the server reports it as "required".
// "sheetRowNumbers[i]" is rows[i]'s own row number in Excel (skipped
// blank rows shift the two apart), for pointing an error at the right line.
// "problems" are cells that can't be sent as they are (e.g. a date that
// isn't a real date) - each with its own Excel row, for the dialog to list
// and to block the upload on, instead of a database error with no row.
export interface CellProblem {
  sheetRow: number
  field: string
  error: string
}

export interface ParsedBulkSheet {
  rows: Record<string, string>[]
  sheetRowNumbers: number[]
  problems: CellProblem[]
}

export async function parseBulkSheet(
  file: File,
  columns: string[],
  maxItems: number,
  dataTypes: ColumnDataTypes = {},
  enumValues: ColumnEnumValues = {}
): Promise<ParsedBulkSheet> {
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
  const problems: CellProblem[] = []
  for (let rowNumber = HEADER_ROW + 1; rowNumber <= sheet.rowCount; rowNumber++) {
    const sheetRow = sheet.getRow(rowNumber)
    const row: Record<string, string> = {}
    columns.forEach((column, index) => {
      const value = cellToString(sheetRow.getCell(index + 1).value)
      if (value === "") {
        return
      }
      const dataType = dataTypes[column]
      if (isDateColumn(dataType) || isTimestampColumn(dataType)) {
        const normalized = normalizeDateValue(value, isDateColumn(dataType))
        if (normalized === null) {
          problems.push({
            sheetRow: rowNumber,
            field: column,
            error: `"${value}" isn't a valid date - use DD-MM-YYYY (e.g. 26-01-2022)${isTimestampColumn(dataType) ? ", optionally with a time (26-01-2022 14:30)" : ""}`,
          })
        }
        row[column] = normalized ?? value
        return
      }
      // An enum cell must be one of its values (typed in another case, e.g.
      // "male", it's corrected to the exact one).
      const allowed = enumValues[column]
      if (allowed?.length) {
        const match = allowed.find((option) => option.toLowerCase() === value.toLowerCase())
        if (!match) {
          problems.push({ sheetRow: rowNumber, field: column, error: `"${value}" isn't allowed - pick one of: ${allowed.join(", ")}` })
        }
        row[column] = match ?? value
        return
      }
      row[column] = value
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
  return { rows, sheetRowNumbers, problems }
}
