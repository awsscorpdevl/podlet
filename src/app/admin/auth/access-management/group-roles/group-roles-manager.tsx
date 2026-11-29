"use client"

import { useState } from "react"
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Plus, Search, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"

// Team -> Group Roles: the Postgres group roles this app created, as a
// table with search, a members filter, sortable columns, pages, create and
// per-row delete. Everything goes through /api/rbac/group-roles (owner
// only; Postgres's and Neon's own roles never show up here - see
// lib/rbac/group-roles.ts).

interface GroupRole {
  name: string
  createdAt: string | null
  memberCount: number
}

interface GroupRolePage {
  groupRoles: GroupRole[]
  total: number
  page: number
  limit: number
}

type SortBy = "name" | "createdAt" | "memberCount"
type MembersFilter = "" | "with" | "without"

interface ListState {
  search: string
  members: MembersFilter
  sortBy: SortBy
  sortDirection: "asc" | "desc"
  page: number
  limit: number
}

const PAGE_SIZE_OPTIONS = [5, 10, 25, 50]

// Same rule the API enforces - checked here too so a typo is caught before
// the request.
const NAME_PATTERN = /^[a-z][a-z0-9_]{2,62}$/

const inputClass =
  "rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"

async function fetchGroupRoles(state: ListState): Promise<GroupRolePage> {
  const params = new URLSearchParams({
    sortBy: state.sortBy,
    sortDirection: state.sortDirection,
    page: String(state.page),
    limit: String(state.limit),
  })
  if (state.search.trim()) params.set("search", state.search.trim())
  if (state.members) params.set("members", state.members)

  const res = await fetch(`/api/rbac/group-roles?${params}`, { cache: "no-store" })
  const body = await res.json()
  if (!res.ok) {
    throw new Error(body?.error ?? "Request failed")
  }
  return body
}

export function GroupRolesManager() {
  const [state, setState] = useState<ListState>({
    search: "",
    members: "",
    sortBy: "createdAt",
    sortDirection: "desc",
    page: 1,
    limit: 10,
  })
  // What's typed in the search box - only becomes the real search
  // (state.search) when the Search button is pressed.
  const [searchInput, setSearchInput] = useState("")
  // keepPreviousData: the old rows stay on screen while the next page /
  // search result loads, instead of flashing "Loading…".
  const { data, error, isFetching } = useQuery({
    queryKey: ["group-roles", state],
    queryFn: () => fetchGroupRoles(state),
    placeholderData: keepPreviousData,
  })

  // Any change to search/filter/page size starts again at page 1.
  function update(changes: Partial<ListState>) {
    setState((current) => ({ ...current, page: 1, ...changes }))
  }

  function toggleSort(sortBy: SortBy) {
    update({
      sortBy,
      sortDirection: state.sortBy === sortBy && state.sortDirection === "asc" ? "desc" : "asc",
    })
  }

  const total = data?.total ?? 0
  const page = data?.page ?? state.page
  const lastPage = Math.max(Math.ceil(total / state.limit), 1)
  const firstRow = total === 0 ? 0 : (page - 1) * state.limit + 1
  const lastRow = Math.min(page * state.limit, total)
  const filtered = state.search.trim() !== "" || state.members !== ""

  return (
    <div className="min-h-svh bg-admin-bg p-6">
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        <div>
          <h1 className="text-2xl font-bold text-admin-text">Group roles</h1>
          <p className="text-sm text-admin-muted">
            Database roles that hold permissions for a group of people. They can&apos;t sign in themselves. Only the
            roles created here are listed.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* A form so pressing Enter in the box is the same as clicking Search. */}
          <form
            className="flex min-w-48 flex-1 gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              update({ search: searchInput })
            }}
          >
            <input
              type="text"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search by name…"
              aria-label="Search group roles by name"
              className={`${inputClass} min-w-0 flex-1`}
            />
            <Button type="submit" size="sm" variant="outline">
              <Search aria-hidden className="size-3.5" />
              Search
            </Button>
          </form>
          <select
            value={state.members}
            onChange={(event) => update({ members: event.target.value as MembersFilter })}
            aria-label="Filter by members"
            className={inputClass}
          >
            <option value="">All roles</option>
            <option value="with">With members</option>
            <option value="without">Without members</option>
          </select>
          {filtered && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchInput("")
                update({ search: "", members: "" })
              }}
            >
              Clear
            </Button>
          )}
          <CreateGroupRoleDialog />
        </div>

        <div className="overflow-x-auto rounded-xl border border-admin-border bg-admin-surface">
          <table className="w-full text-left text-sm">
            <thead className="bg-admin-surface-soft text-xs text-admin-muted">
              <tr>
                <SortableHeader label="Name" field="name" state={state} onSort={toggleSort} />
                <SortableHeader label="Created" field="createdAt" state={state} onSort={toggleSort} />
                <SortableHeader label="Members" field="memberCount" state={state} onSort={toggleSort} />
                <th className="w-24 px-4 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className={isFetching ? "opacity-60" : undefined}>
              {error ? (
                <MessageRow className="text-destructive">{error.message}</MessageRow>
              ) : !data ? (
                <MessageRow>Loading…</MessageRow>
              ) : data.groupRoles.length === 0 ? (
                <MessageRow>{filtered ? "No group roles match." : "No group roles yet - create one."}</MessageRow>
              ) : (
                data.groupRoles.map((role) => (
                  <tr key={role.name} className="border-t border-admin-border">
                    <td className="px-4 py-2 font-mono text-admin-text">{role.name}</td>
                    <td className="px-4 py-2 text-admin-muted">
                      {role.createdAt ? new Date(role.createdAt).toLocaleString() : "-"}
                    </td>
                    <td className="px-4 py-2 text-admin-text">{role.memberCount}</td>
                    <td className="px-4 py-2 text-right">
                      <DeleteGroupRoleButton role={role} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-admin-muted">
          <label className="flex items-center gap-2">
            Rows per page
            <select
              value={state.limit}
              onChange={(event) => update({ limit: Number(event.target.value) })}
              className={inputClass}
            >
              {PAGE_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-2">
            <span>
              {firstRow}-{lastRow} of {total}
            </span>
            <Button
              variant="outline"
              size="sm"
              aria-label="Previous page"
              disabled={page <= 1}
              onClick={() => setState((current) => ({ ...current, page: page - 1 }))}
            >
              <ChevronLeft aria-hidden className="size-3.5" />
            </Button>
            <span>
              Page {page} of {lastPage}
            </span>
            <Button
              variant="outline"
              size="sm"
              aria-label="Next page"
              disabled={page >= lastPage}
              onClick={() => setState((current) => ({ ...current, page: page + 1 }))}
            >
              <ChevronRight aria-hidden className="size-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

function SortableHeader({
  label,
  field,
  state,
  onSort,
}: {
  label: string
  field: SortBy
  state: ListState
  onSort: (field: SortBy) => void
}) {
  const active = state.sortBy === field
  const Icon = !active ? ArrowUpDown : state.sortDirection === "asc" ? ArrowUp : ArrowDown
  return (
    <th className="px-4 py-2 font-medium" aria-sort={active ? (state.sortDirection === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(field)}
        className={`inline-flex items-center gap-1 hover:text-admin-text ${active ? "text-admin-text" : ""}`}
      >
        {label}
        <Icon aria-hidden className="size-3" />
      </button>
    </th>
  )
}

function MessageRow({ children, className = "text-admin-muted" }: { children: React.ReactNode; className?: string }) {
  return (
    <tr>
      <td colSpan={4} className={`px-4 py-8 text-center text-sm ${className}`}>
        {children}
      </td>
    </tr>
  )
}

function CreateGroupRoleDialog() {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setName("")
      setError(null)
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!NAME_PATTERN.test(trimmed)) {
      setError('Use 3-63 lowercase letters, digits and "_", starting with a letter (e.g. "teachers").')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch("/api/rbac/group-roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      })
      const body = await res.json()
      if (!res.ok) {
        throw new Error(body?.error ?? "Request failed")
      }
      setOpen(false)
      await queryClient.invalidateQueries({ queryKey: ["group-roles"] })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button size="sm" />}>
        <Plus aria-hidden className="size-3.5" />
        Create
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Create group role</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1">
            <label htmlFor="group-role-name" className="text-xs font-medium text-admin-muted">
              Name
            </label>
            <input
              id="group-role-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. teachers"
              autoComplete="off"
              autoFocus
              className={`${inputClass} font-mono`}
            />
            <p className="text-xs text-admin-muted">
              Lowercase letters, digits and &quot;_&quot;, starting with a letter. Names starting with &quot;pg_&quot;
              or &quot;neon&quot; are reserved.
            </p>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting || name.trim().length === 0}>
              {submitting ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DeleteGroupRoleButton({ role }: { role: GroupRole }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) setError(null)
  }

  async function handleDelete() {
    setDeleting(true)
    setError(null)
    try {
      const res = await fetch(`/api/rbac/group-roles/${encodeURIComponent(role.name)}`, { method: "DELETE" })
      const body = await res.json()
      if (!res.ok) {
        throw new Error(body?.error ?? "Request failed")
      }
      setOpen(false)
      await queryClient.invalidateQueries({ queryKey: ["group-roles"] })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={<Button variant="outline" size="sm" aria-label={`Delete ${role.name}`} title={`Delete ${role.name}`} />}
      >
        <Trash2 aria-hidden className="size-3.5 text-destructive" />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            Delete <span className="font-mono">{role.name}</span>?
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm text-admin-muted">
          {role.memberCount > 0
            ? `This role still has ${role.memberCount} member${role.memberCount === 1 ? "" : "s"}, so it can't be deleted until they're removed.`
            : "This removes the role from the database. It can't be undone."}
        </p>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" type="button" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button variant="destructive" type="button" disabled={deleting || role.memberCount > 0} onClick={handleDelete}>
            {deleting ? "Deleting…" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
