"use client"

import { useRef, useState } from "react"
import { useInfiniteQuery } from "@tanstack/react-query"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ChevronDown, ChevronUp, Filter, Search } from "lucide-react"
import { useEffect } from "react"
import { callQuery } from "@/lib/query/client"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

// A small client island inside an otherwise server-rendered table: the
// table itself (page.tsx) reads filter/page straight from the URL and
// fetches server-side, no client JS needed for that. This dropdown is
// the one thing that DOES need to be interactive (open/close, its own
// scrollable list of that field's distinct values, and multi-select
// state while the user is still picking). Checking a value only
// updates LOCAL "pending" state - nothing navigates until "Apply" is
// clicked, which then pushes new URL search params (preserving
// whatever else was already there, resetting to page 1), letting the
// server component re-render with the new query.

const PAGE_SIZE = 5

interface UniqueValuesPage {
  values: string[]
  total: number
}

// A literal value embedded directly in condition text (see
// lib/query/request.ts's own escapeDslString / embedded-data-table.tsx's
// own escapeConditionLiteral) - backslashes first, same order, so
// escaping the quote character doesn't get re-escaped by the backslash
// step after it.
function escapeConditionLiteral(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}

// A distinct-values query ("students.distinct-values", or a joined query's
// own) for one column. The search narrows just this column's values.
// "pageParam" is 1-based (useInfiniteQuery), sent as a row offset - sending
// it as-is would move 1 row per page and repeat values.
export async function fetchUniqueValues(queryId: string, field: string, search: string, pageParam: number): Promise<UniqueValuesPage> {
  const { values, total } = await callQuery<{ values: (string | null)[]; total: number }>(queryId, {
    field,
    ...(search ? { filter: `${field} LIKE "%${escapeConditionLiteral(search)}%"` } : {}),
    limit: PAGE_SIZE,
    offset: (pageParam - 1) * PAGE_SIZE,
  })
  return { values: values.map((value) => value ?? ""), total }
}

// "FILTER(field:[v1,v2],field:[v3])" -> {field: [v1,v2]} - splitting on
// "," has to skip commas INSIDE a field's own "[...]" list, since a
// field can now have more than one selected value.
function parseActiveFilters(raw: string | null): Record<string, string[]> {
  if (!raw) {
    return {}
  }
  const match = raw.match(/^FILTER\((.*)\)$/i)
  if (!match) {
    return {}
  }

  const entries: string[] = []
  let depth = 0
  let current = ""
  for (const ch of match[1]) {
    if (ch === "[") depth++
    if (ch === "]") depth--
    if (ch === "," && depth === 0) {
      entries.push(current)
      current = ""
      continue
    }
    current += ch
  }
  if (current.trim().length > 0) {
    entries.push(current)
  }

  const result: Record<string, string[]> = {}
  for (const entry of entries) {
    const colonIndex = entry.indexOf(":")
    if (colonIndex === -1) continue
    const field = entry.slice(0, colonIndex).trim()
    const valueMatch = entry
      .slice(colonIndex + 1)
      .trim()
      .match(/^\[(.*)\]$/)
    if (field && valueMatch) {
      result[field] = valueMatch[1]
        .split(",")
        .map((value) => value.trim())
        .filter((value) => value.length > 0)
    }
  }
  return result
}

// "SORT(field1:asc,field2:desc)" -> this field's own direction, or null.
function parseActiveSort(raw: string | null, field: string): "asc" | "desc" | null {
  if (!raw) {
    return null
  }
  const match = raw.match(/^SORT\((.*)\)$/i)
  if (!match) {
    return null
  }
  for (const entry of match[1].split(",")) {
    const [entryField, direction] = entry.split(":").map((part) => part.trim())
    if (entryField === field && (direction === "asc" || direction === "desc")) {
      return direction
    }
  }
  return null
}

// "field" is the "alias.column" reference every request/URL param uses;
// "label" is what the header shows (the bare column name) - defaults to
// "field" when not given.
export function UniqueFieldDropdown({ queryId, field, label }: { queryId: string; field: string; label?: string }) {
  const [open, setOpen] = useState(false)
  const [pendingValues, setPendingValues] = useState<string[]>([])
  // Local-only, like pendingValues - never navigates, just narrows
  // which values this dropdown fetches. "search" is only the term
  // actually used by the query; "searchInput" is what's currently
  // typed, kept separate so typing alone never refetches (no
  // debounce - only Enter/the search button applies it).
  const [search, setSearch] = useState("")
  const [searchInput, setSearchInput] = useState("")
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const { data, error, isPending, isFetchingNextPage, hasNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ["distinct-values", queryId, field, search],
    queryFn: ({ pageParam }) => fetchUniqueValues(queryId, field, search, pageParam),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) => {
      const loadedSoFar = allPages.reduce((sum, page) => sum + page.values.length, 0)
      return loadedSoFar < lastPage.total ? allPages.length + 1 : undefined
    },
    enabled: open,
  })

  useEffect(() => {
    const sentinel = sentinelRef.current
    const root = scrollRef.current
    if (!open || !sentinel || !root) {
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) {
          fetchNextPage()
        }
      },
      { root }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [open, hasNextPage, isFetchingNextPage, fetchNextPage])

  const activeFilters = parseActiveFilters(searchParams.get("filter"))
  const activeFilterValues = activeFilters[field] ?? []
  const activeSort = parseActiveSort(searchParams.get("sort"), field)
  const values = data?.pages.flatMap((page) => page.values) ?? []

  function handleSort(direction: "asc" | "desc") {
    const params = new URLSearchParams(searchParams.toString())
    params.set("sort", `SORT(${field}:${direction})`)
    params.set("page", "PAGE(1)")
    router.push(`${pathname}?${params.toString()}`)
  }

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      // Start each open from whatever's currently applied, not
      // whatever was left checked from a previous, un-applied session.
      setPendingValues(activeFilterValues)
      setSearch("")
      setSearchInput("")
    }
  }

  function toggleValue(value: string) {
    setPendingValues((prev) => (prev.includes(value) ? prev.filter((existing) => existing !== value) : [...prev, value]))
  }

  function runSearch() {
    setSearch(searchInput.trim())
  }

  function handleApply() {
    const nextFilters = { ...activeFilters }
    if (pendingValues.length > 0) {
      nextFilters[field] = pendingValues
    } else {
      delete nextFilters[field]
    }

    const params = new URLSearchParams(searchParams.toString())
    const entries = Object.entries(nextFilters)
    if (entries.length > 0) {
      params.set("filter", `FILTER(${entries.map(([f, vals]) => `${f}:[${vals.join(",")}]`).join(",")})`)
    } else {
      params.delete("filter")
    }
    params.set("page", "PAGE(1)")
    router.push(`${pathname}?${params.toString()}`)
    setOpen(false)
  }

  return (
    <span className="inline-flex items-center gap-1">
      {label ?? field}
      <span className="flex flex-col">
        <button
          type="button"
          onClick={() => handleSort("asc")}
          aria-label={`Sort ${field} ascending`}
          className="leading-none"
        >
          <ChevronUp aria-hidden className={`size-3 ${activeSort === "asc" ? "text-admin-primary-strong" : "text-admin-muted"}`} />
        </button>
        <button
          type="button"
          onClick={() => handleSort("desc")}
          aria-label={`Sort ${field} descending`}
          className="-mt-1 leading-none"
        >
          <ChevronDown aria-hidden className={`size-3 ${activeSort === "desc" ? "text-admin-primary-strong" : "text-admin-muted"}`} />
        </button>
      </span>
      <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger className="inline-flex items-center gap-1 rounded px-1 hover:text-admin-text">
        <Filter aria-hidden className={`size-3 ${activeFilterValues.length > 0 ? "text-admin-primary-strong" : ""}`} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <div className="flex items-center gap-1.5 px-1.5 py-1 text-xs text-admin-muted">
          <Filter aria-hidden className="size-3" />
          Filter by value
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            runSearch()
          }}
          className="flex items-center gap-1 px-1.5 pb-1.5"
        >
          <input
            type="text"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            onKeyDown={(event) => event.stopPropagation()}
            placeholder={`Search ${field}…`}
            className="w-full rounded border border-admin-border bg-admin-surface px-1.5 py-1 text-xs text-admin-text placeholder:text-admin-muted focus:outline-none focus:ring-1 focus:ring-admin-primary"
          />
          <button
            type="submit"
            aria-label={`Search ${field}`}
            className="shrink-0 rounded p-1 text-admin-muted hover:bg-admin-surface-soft hover:text-admin-text"
          >
            <Search aria-hidden className="size-3.5" />
          </button>
        </form>
        <div ref={scrollRef} className="max-h-56 overflow-y-auto">
          {error && <p className="px-2 py-1.5 text-xs text-admin-muted">{error instanceof Error ? error.message : "Request failed"}</p>}
          {isPending && <p className="px-2 py-1.5 text-xs text-admin-muted">Loading…</p>}
          {!isPending &&
            values.map((value) => (
              <DropdownMenuCheckboxItem key={value} checked={pendingValues.includes(value)} onCheckedChange={() => toggleValue(value)}>
                {value}
              </DropdownMenuCheckboxItem>
            ))}
          <div ref={sentinelRef} className="py-1 text-center text-xs text-admin-muted">
            {isFetchingNextPage && "Loading more…"}
          </div>
        </div>
        <DropdownMenuSeparator />
        <div className="flex justify-end px-1.5 py-1">
          <button
            type="button"
            onClick={handleApply}
            className="rounded bg-admin-primary px-2 py-1 text-xs font-medium text-admin-on-primary hover:bg-admin-primary-strong"
          >
            Apply
          </button>
        </div>
      </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}
