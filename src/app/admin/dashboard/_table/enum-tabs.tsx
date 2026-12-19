"use client"

import { TableLink } from "./table-refresh"
import { usePathname, useSearchParams } from "next/navigation"
import { withFieldFilter } from "./filter-param"

// A row of tabs over a table, one per value of an enum column plus "All" -
// e.g. sessions 2025-2026 / 2026-2027 / 2027-2028. A tab is just that
// column's filter in the URL (the same one its column dropdown sets), so
// sort, search and other filters are kept, and the column dropdown and the
// tabs always agree. "active" is the field's current filter values.
export function EnumTabs({ field, values, active = [] }: { field: string; values: string[]; active?: string[] }) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const href = (selected: string[]) => `${pathname}?${withFieldFilter(searchParams, field, selected).toString()}`
  // One value picked = that tab; none = "All"; several (via the column
  // dropdown) = no tab is exactly it.
  const current = active.length === 0 ? "" : active.length === 1 ? active[0] : null

  const tabs = [{ label: "All", value: "" }, ...values.map((value) => ({ label: value, value }))]
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-admin-border sm:flex-wrap">
      {tabs.map((tab) => {
        const selected = current === tab.value
        return (
          <TableLink
            key={tab.value || "all"}
            role="tab"
            aria-selected={selected}
            href={href(tab.value ? [tab.value] : [])}
            className={`-mb-px shrink-0 whitespace-nowrap rounded-t-md border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
              selected
                ? "border-admin-primary text-admin-primary-strong"
                : "border-transparent text-admin-muted hover:border-admin-border hover:text-admin-text"
            }`}
          >
            {tab.label}
          </TableLink>
        )
      })}
    </div>
  )
}
