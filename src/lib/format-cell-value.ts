// Shared by every admin table view (both the generic [backendId] one
// and the access-management/user fork) that renders a raw row value
// in a read-only cell. A date/timestamp column's real value round-
// trips through NextResponse.json() as a fixed-format ISO string (see
// update-record-dialog.tsx's own formatForInput comment) - unreadable
// as-is in a table cell, so this turns it into 05-Jan-2022 /
// 05-Jan-2022 03:45 PM instead. "time"/"time with
// time zone" and "interval" are already human-readable as the raw
// string Postgres/node-pg returns, so they pass through unchanged.
/** A column holding an image's link, by its name: profilePic, photo, image, avatar... */
export function isImageColumn(column: string): boolean {
  return /(pic|photo|image|avatar)(url)?$/i.test(column)
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

// The school's own clock, the same on the server and in every browser - so
// a time never shows 5½ hours off because the page was built on a UTC server.
const TIME_ZONE = "Asia/Kolkata"

const DATE_TIME_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
})

/** "2022-01-05" -> "05-Jan-2022". */
function formatDay(year: string, month: string, day: string): string {
  return `${day}-${MONTHS[Number(month) - 1] ?? month}-${year}`
}

/** An instant -> "05-Jan-2022 03:45 PM", in the school's time zone. */
export function formatDateTime(date: Date): string {
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    DATE_TIME_PARTS.formatToParts(date).find((p) => p.type === type)?.value ?? ""
  return `${formatDay(part("year"), part("month"), part("day"))} ${part("hour")}:${part("minute")} ${part("dayPeriod").toUpperCase()}`
}

// Dates as DD-Mon-YYYY (05-Jan-2022) and timestamps as DD-Mon-YYYY hh:mm AM/PM,
// whatever the browser's locale.
/** A money column, by its name: courseFee, discountOnFee, courseFeeAfterDiscount... */
export function isFeeColumn(column: string): boolean {
  return /(^fee|Fee)(?![a-z])/.test(column)
}

const RUPEES = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 })

// Pass the column's name to get fees as "₹9,000" (Indian digit grouping).
export function formatCellValue(dataType: string | undefined, raw: unknown, column?: string): string {
  if (raw === null || raw === undefined) {
    return ""
  }
  const text = String(raw)
  if (column && isFeeColumn(column) && text.trim() !== "" && Number.isFinite(Number(text))) {
    return RUPEES.format(Number(text))
  }
  // Read straight off the "YYYY-MM-DD" text, so no timezone can move it to another day.
  if (dataType === "date") {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text)
    return match ? formatDay(match[1], match[2], match[3]) : text
  }
  if (dataType === "timestamp without time zone" || dataType === "timestamp with time zone") {
    const date = new Date(text)
    return Number.isNaN(date.getTime()) ? text : formatDateTime(date)
  }
  return text
}
