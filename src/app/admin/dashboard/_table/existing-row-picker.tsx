"use client"

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { Check, Loader2, Plus, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { callQuery } from "@/lib/query/client"
import { escapeConditionLiteral } from "./client-conditions"
import { fetchClasses, type Course } from "./promote-dialog"

// The first step of a Create that starts from an existing row (see
// CreateRecordDialog's pickExisting), class first: pick the class at the
// top, then a searchable, infinitely scrolling list of the other table's
// rows - e.g. every student with father, mother, Aadhaar and scholar
// number. The list query marks who's already in that class (flagColumn);
// they can't be picked. Tapping anyone else adds them to the class right
// away, and the list stays open for the next one. "New …" is for a row
// that doesn't exist yet. Search ignores upper / lower case.

export interface PickExistingConfig {
  // The query that lists the rows, e.g. "students.get-for-course", and its alias ("S").
  queryId: string
  alias: string
  // This table's column the picked row's id goes into, e.g. "studentId".
  field: string
  // This table's class column, e.g. "courseId" - picked at the top, sent to
  // the list query (under the same name) and with each new row.
  parentField: string
  // Fields of the new row copied from the picked class, as { field: class
  // column } - e.g. { session: "session" }.
  fromParent?: Record<string, keyof Course>
  // The list's column saying "already in the picked class", e.g. "inCourse".
  flagColumn: string
  // The picked row's id column (default "id").
  idColumn?: string
  // Shown big on each row; the details under it, as [column, label].
  labelColumn: string
  detailColumns?: [string, string][]
  // Columns the search box looks in (default: label + detail columns).
  searchColumns?: string[]
  sortColumn?: string
  // Wording.
  title?: string
  parentLabel?: string
  searchPlaceholder?: string
  newLabel?: string
  flaggedLabel?: string
  addedMessage?: string // "{name}" and "{parent}" are filled in
}

const PAGE = 20

export function ExistingRowPicker({
  config,
  backendId,
  enabled,
  parentId,
  onParentChange,
  onNew,
  onAdded,
}: {
  config: PickExistingConfig
  // The table rows are created in, through <backendId>.create.
  backendId: string
  enabled: boolean
  parentId: string
  onParentChange: (id: string) => void
  onNew: () => void
  onAdded: () => void
}) {
  const [search, setSearch] = useState("")
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const term = useDeferredValue(search.trim())
  const sentinelRef = useRef<HTMLLIElement>(null)
  const idColumn = config.idColumn ?? "id"
  const details = config.detailColumns ?? []
  const searchColumns = config.searchColumns ?? [config.labelColumn, ...details.map(([column]) => column)]

  const { data: classes, error: classesError } = useQuery({
    queryKey: ["promote-classes"],
    queryFn: fetchClasses,
    enabled,
  })
  const bySession = useMemo(() => {
    const groups = new Map<string, Course[]>()
    for (const cls of classes ?? []) {
      const key = cls.session ?? "No session"
      groups.set(key, [...(groups.get(key) ?? []), cls])
    }
    return [...groups.entries()]
  }, [classes])
  const parent = classes?.find((cls) => cls.id === parentId)
  const parentName = parent ? `${parent.className}${parent.session ? ` (${parent.session})` : ""}` : ""

  // Only one class to choose from (e.g. a teacher's own): pick it.
  useEffect(() => {
    if (!parentId && classes?.length === 1) onParentChange(classes[0].id)
  }, [classes, parentId, onParentChange])

  const rows = useInfiniteQuery({
    queryKey: ["existing-rows", config.queryId, parentId, term],
    enabled: enabled && Boolean(parentId),
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const like = `"${escapeConditionLiteral(`%${term}%`)}"`
      const filter = term
        ? `(${searchColumns.map((column) => `${config.alias}.${column} LIKE ${like}`).join(" OR ")})`
        : undefined
      const result = await callQuery<{ rows: Record<string, unknown>[]; total: number }>(config.queryId, {
        [config.parentField]: parentId,
        limit: PAGE,
        offset: pageParam,
        sort: [{ field: `${config.alias}.${config.sortColumn ?? config.labelColumn}`, direction: "asc" }],
        ...(filter ? { filter } : {}),
      })
      return { ...result, offset: pageParam }
    },
    getNextPageParam: (last) => (last.offset + last.rows.length < last.total ? last.offset + PAGE : undefined),
  })

  // Infinite scroll: the next page loads when the list's end comes into view.
  const { hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = rows
  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!enabled || !sentinel) return
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) void fetchNextPage()
    })
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [enabled, hasNextPage, isFetchingNextPage, fetchNextPage])

  async function add(row: Record<string, unknown>) {
    const id = String(row[idColumn] ?? "")
    const name = String(row[config.labelColumn] ?? id)
    setBusyId(id)
    setError(null)
    setMessage(null)
    try {
      const copied = Object.fromEntries(
        Object.entries(config.fromParent ?? {}).map(([field, column]) => [field, String(parent?.[column] ?? "")])
      )
      await callQuery(`${backendId}.create`, { ...copied, [config.field]: id, [config.parentField]: parentId })
      setMessage((config.addedMessage ?? "Added {name} to {parent}.").replace("{name}", name).replace("{parent}", parentName))
      await refetch()
      onAdded()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setBusyId(null)
    }
  }

  const list = rows.data?.pages.flatMap((page) => page.rows) ?? []
  const total = rows.data?.pages[0]?.total

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <label className="flex shrink-0 flex-col gap-1">
        <span className="text-xs font-medium text-admin-muted">{config.parentLabel ?? "Class"}</span>
        <select
          value={parentId}
          onChange={(event) => {
            onParentChange(event.target.value)
            setMessage(null)
            setError(null)
          }}
          className="rounded border border-admin-border bg-admin-surface px-2.5 py-2 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"
        >
          <option value="">{classes ? "Pick a class…" : "Loading classes…"}</option>
          {bySession.map(([session, list]) => (
            <optgroup key={session} label={session}>
              {list.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.className}
                  {cls.code ? ` - ${cls.code}` : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {classesError && (
          <span className="text-xs text-destructive">
            {classesError instanceof Error ? classesError.message : "Couldn't load the classes."}
          </span>
        )}
      </label>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-admin-muted" />
          <input
            value={search}
            disabled={!parentId}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={config.searchPlaceholder ?? "Search…"}
            className="w-full rounded-lg border border-admin-border bg-admin-surface py-2 pl-8 pr-3 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary disabled:opacity-60"
          />
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onNew}>
          <Plus aria-hidden className="size-3.5" />
          {config.newLabel ?? "New"}
        </Button>
      </div>

      {message && (
        <p className="shrink-0 rounded-lg border border-admin-border bg-admin-primary-soft px-3 py-2 text-sm text-admin-text">
          {message}
        </p>
      )}
      {error && <p className="shrink-0 text-sm text-destructive">{error}</p>}

      <ul className="min-h-0 flex-1 divide-y divide-admin-border overflow-y-auto rounded-lg border border-admin-border">
        {!parentId ? (
          <li className="px-3 py-6 text-center text-sm text-admin-muted">
            Pick a {(config.parentLabel ?? "class").toLowerCase()} first.
          </li>
        ) : rows.error ? (
          <li className="px-3 py-3 text-sm text-destructive">
            {rows.error instanceof Error ? rows.error.message : "Couldn't load the list"}
          </li>
        ) : rows.isLoading ? (
          <li className="flex items-center gap-2 px-3 py-3 text-sm text-admin-muted">
            <Loader2 aria-hidden className="size-4 animate-spin" /> Loading…
          </li>
        ) : list.length === 0 ? (
          <li className="px-3 py-6 text-center text-sm text-admin-muted">
            {term ? <>Nothing matches &quot;{term}&quot;.</> : "Nothing here yet."}{" "}
            <button type="button" onClick={onNew} className="font-medium text-admin-primary hover:underline">
              {config.newLabel ?? "Create new"}
            </button>
          </li>
        ) : (
          list.map((row) => {
            const id = String(row[idColumn])
            const already = row[config.flagColumn] === true
            return (
              <li key={id}>
                <button
                  type="button"
                  disabled={already || busyId !== null}
                  onClick={() => add(row)}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left enabled:hover:bg-admin-surface-soft disabled:cursor-default"
                >
                  <span className={`min-w-0 flex-1 ${already ? "opacity-60" : ""}`}>
                    <span className="block truncate font-medium text-admin-text">
                      {String(row[config.labelColumn] ?? id)}
                    </span>
                    {details.length > 0 && (
                      <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-admin-muted">
                        {details.map(([column, label]) => (
                          <span key={column}>
                            {label}:{" "}
                            <span className="text-admin-text">
                              {row[column] == null || row[column] === "" ? "-" : String(row[column])}
                            </span>
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                  {already ? (
                    <span className="flex shrink-0 items-center gap-1 rounded-full bg-admin-surface-soft px-2 py-0.5 text-xs text-admin-muted">
                      <Check aria-hidden className="size-3" />
                      {config.flaggedLabel ?? "Already added"}
                    </span>
                  ) : busyId === id ? (
                    <Loader2 aria-hidden className="size-4 shrink-0 animate-spin text-admin-muted" />
                  ) : (
                    <span className="shrink-0 rounded-full border border-admin-border px-2 py-0.5 text-xs font-medium text-admin-primary">
                      Add
                    </span>
                  )}
                </button>
              </li>
            )
          })
        )}
        <li ref={sentinelRef} className="h-px border-none" />
        {isFetchingNextPage && (
          <li className="flex items-center gap-2 px-3 py-2 text-xs text-admin-muted">
            <Loader2 aria-hidden className="size-3.5 animate-spin" /> Loading more…
          </li>
        )}
        {!hasNextPage && total !== undefined && list.length > 0 && (
          <li className="px-3 py-2 text-center text-[11px] text-admin-muted">{total} in all</li>
        )}
      </ul>
    </div>
  )
}
