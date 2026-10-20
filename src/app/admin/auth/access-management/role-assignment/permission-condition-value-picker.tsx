"use client"

import { useState } from "react"
import { useQuery, useInfiniteQuery } from "@tanstack/react-query"
import { Search } from "lucide-react"
import { fetchChunkMetadata } from "./chunk-metadata"
import { fetchUniqueValues } from "./unique-field-dropdown"

// Mirrors orchestration-backend's own backend-chunk-sync.service.ts ->
// toKebabCase exactly ("AcademicClass" -> "academic-class") - the one
// piece of server-side convention this has to duplicate, since there's
// no client-facing "look up a chunk id by its real table name" endpoint.
// A FieldAccess row only ever carries its own TableAccess row's
// "tableName" (e.g. "User"), never the chunk id ("user") that actually
// serves it - this is how that gap gets closed. Stable/foundational
// enough a convention (every other chunk-id derivation in this app
// already depends on it) that duplicating it here is low-risk, same
// reasoning client-conditions.ts's own two copies already accepted.
export function toKebabCase(tableName: string): string {
  return tableName
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .toLowerCase()
}

// Shared between Create/UpdatePermissionConditionDialog - a row-level
// permission condition is only ever useful when its value actually
// exists in the TARGET table's own data, so both dialogs let the admin
// pick a real value (via the same "distinct-values" mechanism
// UniqueFieldDropdown already uses for column filters) instead of typing
// one blind, while "value"/"onChange" still leave free text as a
// fallback for a value that doesn't exist yet.
export function PermissionConditionValuePicker({
  tableName,
  fieldName,
  value,
  onChange,
  enabled,
}: {
  tableName: string
  fieldName: string
  value: string
  onChange: (value: string) => void
  // Gates every fetch below (both the target chunk's own metadata and
  // its distinct values) - false while the owning dialog is closed, so
  // opening/closing doesn't needlessly refetch on every render.
  enabled: boolean
}) {
  const [search, setSearch] = useState("")
  const [searchInput, setSearchInput] = useState("")

  const backendId = toKebabCase(tableName)

  // Only the target chunk's own "alias" is actually needed here (to
  // build "alias.fieldName" for distinct-values' own "field") - not
  // re-derived client-side the way "backendId" above has to be, since
  // the chunk's own metadata already states it directly.
  const { data: targetMetadata } = useQuery({
    queryKey: ["chunk-meta", backendId],
    queryFn: () => fetchChunkMetadata(backendId),
    enabled,
  })
  const field = targetMetadata ? `${targetMetadata.alias}.${fieldName}` : ""

  const {
    data,
    error,
    isPending,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
  } = useInfiniteQuery({
    queryKey: ["distinct-values", backendId, field, search],
    queryFn: ({ pageParam }) => fetchUniqueValues(backendId, field, search, pageParam),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) => {
      const loadedSoFar = allPages.reduce((sum, page) => sum + page.values.length, 0)
      return loadedSoFar < lastPage.total ? allPages.length + 1 : undefined
    },
    enabled: enabled && Boolean(field),
  })
  const values = data?.pages.flatMap((page) => page.values) ?? []

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-admin-muted">
        Existing values of <span className="font-mono">{fieldName}</span>
      </span>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          setSearch(searchInput.trim())
        }}
        className="flex items-center gap-1"
      >
        <input
          type="text"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder={`Search ${fieldName}…`}
          className="w-full rounded border border-admin-border bg-admin-surface px-2 py-1 text-xs text-admin-text placeholder:text-admin-muted focus:outline-none focus:ring-1 focus:ring-admin-primary"
        />
        <button
          type="submit"
          aria-label={`Search ${fieldName}`}
          className="shrink-0 rounded p-1 text-admin-muted hover:bg-admin-surface-soft hover:text-admin-text"
        >
          <Search aria-hidden className="size-3.5" />
        </button>
      </form>
      <div className="max-h-40 overflow-y-auto rounded border border-admin-border">
        {error && (
          <p className="px-2 py-1.5 text-xs text-admin-muted">
            {error instanceof Error ? error.message : "Request failed"}
          </p>
        )}
        {isPending && <p className="px-2 py-1.5 text-xs text-admin-muted">Loading…</p>}
        {!isPending && values.length === 0 && (
          <p className="px-2 py-1.5 text-xs text-admin-muted">No values found.</p>
        )}
        {values.map((entry, index) => (
          <button
            key={`${entry}-${index}`}
            type="button"
            onClick={() => onChange(entry)}
            className={`block w-full truncate px-2 py-1.5 text-left text-sm hover:bg-admin-surface-soft ${
              value === entry ? "bg-admin-primary-soft text-admin-primary-strong" : "text-admin-text"
            }`}
          >
            {entry}
          </button>
        ))}
        {hasNextPage && (
          <button
            type="button"
            onClick={() => fetchNextPage()}
            disabled={isFetchingNextPage}
            className="block w-full px-2 py-1.5 text-center text-xs text-admin-muted hover:bg-admin-surface-soft"
          >
            {isFetchingNextPage ? "Loading…" : "Load more"}
          </button>
        )}
      </div>
    </div>
  )
}
