"use client"

import { useEffect, useRef, useState } from "react"
import { useInfiniteQuery } from "@tanstack/react-query"
import { ChevronDown, ChevronUp, Filter, Search } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { fetchUniqueValues } from "./unique-field-dropdown"

// Local-state twin of UniqueFieldDropdown - the exact same sort/
// filter-by-value UI (chevrons + a searchable, multi-select value
// dropdown with an Apply button), but driven by props/callbacks
// instead of the URL. UniqueFieldDropdown reads/writes useSearchParams
// itself because page.tsx (a Server Component) can't hand it a
// callback prop - EmbeddedDataTable is a Client Component holding its
// own state, so passing callbacks down is fine, and doing so here
// means this can be reused inside a dialog (a page.tsx-style URL
// wouldn't make sense there).
export function EmbeddedColumnHeader({
  backendId,
  field,
  label,
  activeSort,
  activeFilterValues,
  onSort,
  onApplyFilter,
}: {
  backendId: string
  // "alias.column" for the distinct-values request; "label" is what's
  // shown (the bare column name) - same split as UniqueFieldDropdown.
  field: string
  label?: string
  activeSort: "asc" | "desc" | null
  activeFilterValues: string[]
  onSort: (direction: "asc" | "desc") => void
  onApplyFilter: (values: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [pendingValues, setPendingValues] = useState<string[]>([])
  const [search, setSearch] = useState("")
  const [searchInput, setSearchInput] = useState("")
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  const { data, error, isPending, isFetchingNextPage, hasNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ["distinct-values", backendId, field, search],
    queryFn: ({ pageParam }) => fetchUniqueValues(`${backendId}.distinct-values`, field, search, pageParam),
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

  const values = data?.pages.flatMap((page) => page.values) ?? []

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setPendingValues(activeFilterValues)
      setSearch("")
      setSearchInput("")
    }
  }

  function toggleValue(value: string) {
    setPendingValues((prev) => (prev.includes(value) ? prev.filter((existing) => existing !== value) : [...prev, value]))
  }

  return (
    <span className="inline-flex items-center gap-1">
      {label ?? field}
      <span className="flex flex-col">
        <button type="button" onClick={() => onSort("asc")} aria-label={`Sort ${field} ascending`} className="leading-none">
          <ChevronUp aria-hidden className={`size-3 ${activeSort === "asc" ? "text-admin-primary-strong" : "text-admin-muted"}`} />
        </button>
        <button type="button" onClick={() => onSort("desc")} aria-label={`Sort ${field} descending`} className="-mt-1 leading-none">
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
              setSearch(searchInput.trim())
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
              onClick={() => {
                onApplyFilter(pendingValues)
                setOpen(false)
              }}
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
