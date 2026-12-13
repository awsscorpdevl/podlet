"use client"

import { useState } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useTableRefresh } from "./table-refresh"

// "SEARCH(term:[*])" -> term, so the input shows whatever search is
// currently applied (e.g. after a page reload) instead of starting
// blank.
function parseActiveSearch(raw: string | null): string {
  if (!raw) {
    return ""
  }
  const match = raw.match(/^SEARCH\((.*):\[\*\]\)$/i)
  return match ? match[1] : ""
}

// Deliberately not debounced - typing alone never navigates. The term
// only becomes a request when the button is clicked (or Enter is
// pressed, which submits the same form), same one-shot behavior as the
// pagination/page-size Links elsewhere on this page.
export function SearchBox() {
  const { navigate } = useTableRefresh()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [term, setTerm] = useState(() => parseActiveSearch(searchParams.get("search")))

  function runSearch(nextTerm: string) {
    const params = new URLSearchParams(searchParams.toString())
    const trimmed = nextTerm.trim()
    if (trimmed) {
      params.set("search", `SEARCH(${trimmed}:[*])`)
    } else {
      params.delete("search")
    }
    params.set("page", "PAGE(1)")
    navigate(`${pathname}?${params.toString()}`)
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        runSearch(term)
      }}
      className="flex w-full items-center gap-2 sm:w-auto"
    >
      <div className="relative min-w-0 flex-1 sm:flex-none">
        <input
          type="text"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder="Search all fields…"
          className="w-full rounded-lg sm:w-64 border border-admin-border bg-admin-surface py-1.5 pr-7 pl-3 text-sm text-admin-text placeholder:text-admin-muted focus:outline-none focus:ring-2 focus:ring-admin-primary"
        />
        {term && (
          <button
            type="button"
            onClick={() => {
              setTerm("")
              runSearch("")
            }}
            aria-label="Clear search"
            className="absolute inset-y-0 right-1.5 flex items-center text-admin-muted hover:text-admin-text"
          >
            <X aria-hidden className="size-3.5" />
          </button>
        )}
      </div>
      <Button type="submit" size="sm">
        <Search aria-hidden className="size-3.5" />
        Search
      </Button>
    </form>
  )
}
