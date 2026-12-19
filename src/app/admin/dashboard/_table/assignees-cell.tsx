"use client"

import { useDeferredValue, useEffect, useRef, useState } from "react"
import { useTableRefresh } from "./table-refresh"
import { useInfiniteQuery } from "@tanstack/react-query"
import { Check, ChevronDown, Loader2, Search, Users, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { callQuery } from "@/lib/query/client"
import { escapeConditionLiteral } from "./client-conditions"

// A table cell for the people assigned to a row (e.g. a course's class
// teachers): a button with how many there are. It opens a dialog with
// AssigneesPanel - the assigned people as removable name badges, and a
// searchable dropdown of users (email / name / username, 20 more loading as
// you scroll) to add more. Every add / remove is saved at once, through the
// row's own add / remove queries (e.g. courses.add-class-teacher).

export interface AssigneesConfig {
  // The row's column holding [{ id, email, name }] and the row's id column.
  column: string
  idColumn: string
  // The add / remove queries' field for the row's id (e.g. "courseId"); the
  // user goes in "userId".
  rowIdField: string
  addQueryId: string
  removeQueryId: string
  // e.g. "Class teachers".
  label: string
  // What the row is called in the dialog's heading, e.g. its "className".
  titleColumn?: string
}

export interface Assignee {
  id: string
  email: string | null
  name: string | null
}

interface UserOption {
  id: string
  email: string | null
  username: string | null
  firstName: string | null
  lastName: string | null
}

const PAGE = 20

const nameOf = (user: { firstName?: string | null; lastName?: string | null; username?: string | null }) =>
  [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username || null

export function AssigneesCell({ row, config }: { row: Record<string, unknown>; config: AssigneesConfig }) {
  const { refresh } = useTableRefresh()
  const saved = Array.isArray(row[config.column]) ? (row[config.column] as Assignee[]) : []
  const [open, setOpen] = useState(false)
  const title = config.titleColumn ? row[config.titleColumn] : null
  const count = saved.length

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            type="button"
            size="sm"
            variant={count > 0 ? "outline" : "ghost"}
            title={saved.map((a) => a.name || a.email || a.id).join(", ") || `No ${config.label.toLowerCase()}`}
          />
        }
      >
        <Users aria-hidden className="size-3.5" />
        {count > 0 ? `${count} assigned` : "Assign"}
      </DialogTrigger>

      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-md">
        <DialogHeader className="shrink-0">
          <DialogTitle>
            {config.label}
            {title ? ` · ${String(title)}` : ""}
          </DialogTitle>
          <DialogDescription>Changes are saved as soon as you add or remove someone.</DialogDescription>
        </DialogHeader>

        {/* Mounted on open, so it starts from the row's saved list. */}
        {open && (
          <AssigneesPanel
            rowId={String(row[config.idColumn] ?? "")}
            initial={saved}
            config={config}
            onChanged={() => refresh()}
          />
        )}

        <DialogFooter className="shrink-0">
          <Button type="button" onClick={() => setOpen(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// The people assigned to one row, as removable badges, and the user
// dropdown to add more - each change saved at once, then onChanged.
export function AssigneesPanel({
  rowId,
  initial,
  config,
  onChanged,
}: {
  rowId: string
  initial: Assignee[]
  config: Pick<AssigneesConfig, "rowIdField" | "addQueryId" | "removeQueryId">
  onChanged: () => void
}) {
  // The list as changed here, so a change shows at once.
  const [assigned, setAssigned] = useState<Assignee[]>(initial)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function change(user: Assignee, add: boolean) {
    setBusy(user.id)
    setError(null)
    try {
      await callQuery(add ? config.addQueryId : config.removeQueryId, { [config.rowIdField]: rowId, userId: user.id })
      setAssigned((current) => (add ? [...current, user] : current.filter((a) => a.id !== user.id)))
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the change")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-admin-muted">Assigned ({assigned.length})</span>
        {assigned.length === 0 ? (
          <p className="rounded-lg border border-dashed border-admin-border px-3 py-3 text-center text-sm text-admin-muted">
            Nobody yet - pick someone below.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {assigned.map((person) => (
              <span
                key={person.id}
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-admin-primary-soft py-1 pl-3 pr-1 text-sm text-admin-primary-strong"
                title={person.email ?? person.id}
              >
                <span className="truncate">{person.name || person.email || person.id}</span>
                <button
                  type="button"
                  aria-label={`Remove ${person.name || person.email || person.id}`}
                  disabled={busy !== null}
                  onClick={() => change(person, false)}
                  className="rounded-full p-0.5 hover:bg-black/10 disabled:opacity-50"
                >
                  {busy === person.id ? (
                    <Loader2 aria-hidden className="size-3.5 animate-spin" />
                  ) : (
                    <X aria-hidden className="size-3.5" />
                  )}
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <UserPicker
        assignedIds={new Set(assigned.map((a) => a.id))}
        busy={busy}
        onToggle={(user, isAssigned) => change({ id: user.id, email: user.email, name: nameOf(user) }, !isAssigned)}
      />

      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

// A dropdown of users: a search box that opens a list underneath, loading 20
// more as its end scrolls into view. Already-assigned users are ticked;
// clicking one adds or removes them.
function UserPicker({
  assignedIds,
  busy,
  onToggle,
}: {
  assignedIds: Set<string>
  busy: string | null
  onToggle: (user: UserOption, isAssigned: boolean) => void
}) {
  const [search, setSearch] = useState("")
  const [listOpen, setListOpen] = useState(false)
  const term = useDeferredValue(search.trim())
  const boxRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLLIElement>(null)

  const users = useInfiniteQuery({
    queryKey: ["assignee-users", term],
    enabled: listOpen,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const like = `"${escapeConditionLiteral(`%${term}%`)}"`
      const filter = term
        ? `(U.email LIKE ${like} OR U.firstName LIKE ${like} OR U.lastName LIKE ${like} OR U.username LIKE ${like})`
        : undefined
      const result = await callQuery<{ rows: UserOption[]; total: number }>("user.get", {
        limit: PAGE,
        offset: pageParam,
        sort: [{ field: "U.email", direction: "asc" }],
        ...(filter ? { filter } : {}),
      })
      return { ...result, offset: pageParam }
    },
    getNextPageParam: (last) => (last.offset + last.rows.length < last.total ? last.offset + PAGE : undefined),
  })

  // The list closes on a click outside the picker.
  useEffect(() => {
    if (!listOpen) return
    const onDown = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setListOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [listOpen])

  // Infinite scroll: the next page loads when the list's end comes into view.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = users
  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!listOpen || !sentinel) return
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) void fetchNextPage()
    })
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [listOpen, hasNextPage, isFetchingNextPage, fetchNextPage])

  const options = users.data?.pages.flatMap((page) => page.rows) ?? []
  const total = users.data?.pages[0]?.total

  return (
    <div className="flex flex-col gap-2" ref={boxRef}>
      <span className="text-xs font-medium text-admin-muted">Add people</span>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-admin-muted" />
        <input
          value={search}
          onChange={(event) => {
            setSearch(event.target.value)
            setListOpen(true)
          }}
          onFocus={() => setListOpen(true)}
          placeholder="Search by email or name…"
          className="w-full rounded-lg border border-admin-border bg-admin-surface py-2 pl-8 pr-8 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"
        />
        <button
          type="button"
          aria-label={listOpen ? "Close the list" : "Open the list"}
          onClick={() => setListOpen(!listOpen)}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-admin-muted hover:text-admin-text"
        >
          <ChevronDown aria-hidden className={`size-4 transition-transform ${listOpen ? "rotate-180" : ""}`} />
        </button>

        {listOpen && (
          <ul className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-lg border border-admin-border bg-admin-surface py-1 shadow-lg">
            {users.error ? (
              <li className="px-3 py-2 text-xs text-destructive">
                {users.error instanceof Error ? users.error.message : "Couldn't load people"}
              </li>
            ) : users.isLoading ? (
              <li className="flex items-center gap-2 px-3 py-2 text-xs text-admin-muted">
                <Loader2 aria-hidden className="size-3.5 animate-spin" /> Loading…
              </li>
            ) : options.length === 0 ? (
              <li className="px-3 py-2 text-xs text-admin-muted">No one matches &quot;{term}&quot;.</li>
            ) : (
              options.map((user) => {
                const isAssigned = assignedIds.has(user.id)
                const name = nameOf(user)
                return (
                  <li key={user.id}>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => onToggle(user, isAssigned)}
                      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-admin-surface-soft disabled:opacity-60 ${
                        isAssigned ? "bg-admin-primary-soft/50" : ""
                      }`}
                    >
                      <span
                        className={`flex size-4 shrink-0 items-center justify-center rounded border ${
                          isAssigned ? "border-admin-primary bg-admin-primary text-white" : "border-admin-border"
                        }`}
                      >
                        {busy === user.id ? (
                          <Loader2 aria-hidden className="size-3 animate-spin text-admin-muted" />
                        ) : (
                          isAssigned && <Check aria-hidden className="size-3" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-admin-text">{name ?? user.email ?? user.id}</span>
                        {name && user.email && <span className="block truncate text-xs text-admin-muted">{user.email}</span>}
                      </span>
                    </button>
                  </li>
                )
              })
            )}
            <li ref={sentinelRef} className="h-1" />
            {users.isFetchingNextPage && (
              <li className="flex items-center gap-2 px-3 py-1.5 text-xs text-admin-muted">
                <Loader2 aria-hidden className="size-3 animate-spin" /> Loading more…
              </li>
            )}
            {!hasNextPage && total !== undefined && options.length > 0 && (
              <li className="px-3 py-1.5 text-center text-[11px] text-admin-muted">
                {total} {total === 1 ? "person" : "people"}
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  )
}
