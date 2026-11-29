// Shared by every admin table view (both the generic [backendId] one
// and the access-management/user fork) that renders a raw row value
// in a read-only cell. A date/timestamp column's real value round-
// trips through NextResponse.json() as a fixed-format ISO string (see
// update-record-dialog.tsx's own formatForInput comment) - unreadable
// as-is in a table cell, so this turns it into a locale date/
// date-time string instead. "date" is parsed as UTC noon-of-day
// (not the raw UTC-midnight string) so a negative-offset viewer
// timezone can't roll it back to the previous day - same local-shift
// hazard formatForInput avoids by slicing instead of parsing. A
// timestamp (with or without tz) is a real instant, so converting via
// the viewer's own local timezone is correct there. "time"/"time with
// time zone" and "interval" are already human-readable as the raw
// string Postgres/node-pg returns, so they pass through unchanged.
export function formatCellValue(dataType: string | undefined, raw: unknown): string {
  if (raw === null || raw === undefined) {
    return ""
  }
  const text = String(raw)
  // Always DD/MM/YYYY (e.g. 01/05/2022), whatever the browser's locale -
  // the same day-first order the Excel upload uses. Read straight off the
  // "YYYY-MM-DD" text, so no timezone can move it to another day.
  if (dataType === "date") {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text)
    return match ? `${match[3]}/${match[2]}/${match[1]}` : text
  }
  if (dataType === "timestamp without time zone" || dataType === "timestamp with time zone") {
    const date = new Date(text)
    return Number.isNaN(date.getTime()) ? text : date.toLocaleString()
  }
  return text
}
