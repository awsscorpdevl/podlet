"use client"

import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Pencil, Plus, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"

// Team -> App User Roles: a table of who acts as which group role, with the
// row key per table that becomes app.user_id when their queries on that
// table run. Create, edit the table keys, delete. Everything goes through
// /api/rbac/app-user-roles (owner only).

interface AppUserRole {
  id: string
  userId: string
  roleName: string
  tableObjectId: Record<string, string>
  createdAt: string | null
}

interface AppUser {
  id: string
  email: string | null
  name: string | null
}

// One table -> key row in the editor.
interface KeyRow {
  table: string
  key: string
}

const QUERY_KEY = ["app-user-roles"]

const inputClass =
  "rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"

async function getJson<T>(url: string, pick: (body: Record<string, unknown>) => T): Promise<T> {
  const res = await fetch(url, { cache: "no-store" })
  const body = await res.json()
  if (!res.ok) {
    throw new Error(body?.error ?? "Request failed")
  }
  return pick(body)
}

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const json = await res.json()
  if (!res.ok) {
    throw new Error(json?.error ?? "Request failed")
  }
  return json
}

function userLabel(user: AppUser | undefined, fallbackId: string): string {
  if (!user) return fallbackId
  return [user.name, user.email].filter(Boolean).join(" · ") || user.id
}

// The pickers' lists: users, group roles, tables.
function useOptions() {
  const users = useQuery({
    queryKey: ["rbac-users"],
    queryFn: () => getJson("/api/rbac/users", (b) => b.users as AppUser[]),
  })
  const roles = useQuery({
    queryKey: ["group-roles", "all"],
    queryFn: () => getJson("/api/rbac/group-roles?limit=100", (b) => (b.groupRoles as { name: string }[]).map((r) => r.name)),
  })
  const tables = useQuery({
    queryKey: ["rbac-tables"],
    queryFn: () => getJson("/api/rbac/tables", (b) => (b.tables as { name: string }[]).map((t) => t.name)),
  })
  return { users: users.data ?? [], roles: roles.data ?? [], tables: tables.data ?? [] }
}

export function AppUserRolesManager() {
  const { data: mappings, error } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => getJson("/api/rbac/app-user-roles", (b) => b.appUserRoles as AppUserRole[]),
  })
  const options = useOptions()
  const usersById = new Map(options.users.map((user) => [user.id, user]))

  return (
    <div className="min-h-svh bg-admin-bg p-6">
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold text-admin-text">App user roles</h1>
            <p className="text-sm text-admin-muted">
              Which group role each user acts as. For each table you can give the key of the user&apos;s own row - it&apos;s
              what <span className="font-mono">app.user_id</span> is set to when their queries on that table run, so
              &quot;is the current user&quot; row rules match it.
            </p>
          </div>
          <MappingDialog mode="create" options={options} />
        </div>

        <div className="overflow-x-auto rounded-xl border border-admin-border bg-admin-surface">
          <table className="w-full text-left text-sm">
            <thead className="bg-admin-surface-soft text-xs text-admin-muted">
              <tr>
                <th className="px-4 py-2 font-medium">User</th>
                <th className="px-4 py-2 font-medium">Group role</th>
                <th className="px-4 py-2 font-medium">Table keys (app.user_id)</th>
                <th className="w-28 px-4 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {error ? (
                <MessageRow className="text-destructive">{error.message}</MessageRow>
              ) : !mappings ? (
                <MessageRow>Loading…</MessageRow>
              ) : mappings.length === 0 ? (
                <MessageRow>No app user roles yet - add one.</MessageRow>
              ) : (
                mappings.map((mapping) => (
                  <tr key={mapping.id} className="border-t border-admin-border align-top">
                    <td className="px-4 py-2 text-admin-text">
                      {userLabel(usersById.get(mapping.userId), mapping.userId)}
                      <span className="block font-mono text-xs text-admin-muted">{mapping.userId}</span>
                    </td>
                    <td className="px-4 py-2 font-mono text-admin-text">{mapping.roleName}</td>
                    <td className="px-4 py-2">
                      {Object.keys(mapping.tableObjectId).length === 0 ? (
                        <span className="text-xs text-admin-muted">None</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {Object.entries(mapping.tableObjectId).map(([table, key]) => (
                            <span
                              key={table}
                              className="rounded border border-admin-border bg-admin-surface-soft px-1.5 py-0.5 font-mono text-xs text-admin-text"
                            >
                              {table}: {key}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <div className="inline-flex gap-1.5">
                        <MappingDialog mode="edit" mapping={mapping} options={options} />
                        <DeleteMappingButton
                          mapping={mapping}
                          label={userLabel(usersById.get(mapping.userId), mapping.userId)}
                        />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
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

// Create: pick user + role + table keys. Edit: user and role are fixed (the
// API only changes the table keys), so they're shown, not editable.
function MappingDialog({
  mode,
  mapping,
  options,
}: {
  mode: "create" | "edit"
  mapping?: AppUserRole
  options: ReturnType<typeof useOptions>
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [userId, setUserId] = useState("")
  const [roleName, setRoleName] = useState("")
  const [keys, setKeys] = useState<KeyRow[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setUserId(mapping?.userId ?? "")
      setRoleName(mapping?.roleName ?? "")
      setKeys(Object.entries(mapping?.tableObjectId ?? {}).map(([table, key]) => ({ table, key })))
      setError(null)
    }
  }

  const usedTables = new Set(keys.map((row) => row.table))
  const freeTables = options.tables.filter((table) => !usedTables.has(table))

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (mode === "create" && (!userId || !roleName)) {
      setError("Pick a user and a group role.")
      return
    }
    if (keys.some((row) => !row.table || !row.key.trim())) {
      setError("Every table row needs a table and a key - or remove the row.")
      return
    }
    const tableObjectId = Object.fromEntries(keys.map((row) => [row.table, row.key.trim()]))
    setSubmitting(true)
    setError(null)
    try {
      if (mode === "create") {
        await send("/api/rbac/app-user-roles", "POST", { userId, roleName, tableObjectId })
      } else {
        await send(`/api/rbac/app-user-roles/${encodeURIComponent(mapping!.id)}`, "PATCH", { tableObjectId })
      }
      setOpen(false)
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          mode === "create" ? (
            <Button size="sm" />
          ) : (
            <Button variant="outline" size="sm" aria-label="Edit table keys" title="Edit table keys" />
          )
        }
      >
        {mode === "create" ? (
          <>
            <Plus aria-hidden className="size-3.5" />
            Add
          </>
        ) : (
          <Pencil aria-hidden className="size-3.5" />
        )}
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-lg">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-col gap-4">
          <DialogHeader className="shrink-0">
            <DialogTitle>{mode === "create" ? "Add app user role" : "Edit table keys"}</DialogTitle>
          </DialogHeader>

          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
            <label className="flex flex-col gap-1 text-xs font-medium text-admin-muted">
              User
              {mode === "create" ? (
                <select value={userId} onChange={(event) => setUserId(event.target.value)} className={inputClass}>
                  <option value="">Pick a user…</option>
                  {options.users.map((user) => (
                    <option key={user.id} value={user.id}>
                      {userLabel(user, user.id)} ({user.id})
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-sm font-normal text-admin-text">
                  {userLabel(
                    options.users.find((u) => u.id === mapping!.userId),
                    mapping!.userId
                  )}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-admin-muted">
              Group role
              {mode === "create" ? (
                <select value={roleName} onChange={(event) => setRoleName(event.target.value)} className={`${inputClass} font-mono`}>
                  <option value="">Pick a group role…</option>
                  {options.roles.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="font-mono text-sm font-normal text-admin-text">{mapping!.roleName}</span>
              )}
              {mode === "create" && options.roles.length === 0 && (
                <span className="font-normal">No group roles yet - create one under Team → Group Roles.</span>
              )}
            </label>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-admin-muted">
                Table keys - the user&apos;s own row in each table (becomes app.user_id)
              </span>
              {keys.length === 0 && <span className="text-xs text-admin-muted">None yet.</span>}
              {keys.map((row, index) => (
                <div key={index} className="flex items-center gap-2">
                  <select
                    value={row.table}
                    onChange={(event) =>
                      setKeys(keys.map((r, i) => (i === index ? { ...r, table: event.target.value } : r)))
                    }
                    aria-label="Table"
                    className={`${inputClass} font-mono`}
                  >
                    {[row.table, ...freeTables].filter(Boolean).map((table) => (
                      <option key={table} value={table}>
                        {table}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={row.key}
                    onChange={(event) => setKeys(keys.map((r, i) => (i === index ? { ...r, key: event.target.value } : r)))}
                    placeholder="e.g. STU00001"
                    aria-label={`Key for ${row.table}`}
                    className={`${inputClass} min-w-0 flex-1 font-mono`}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label="Remove table key"
                    onClick={() => setKeys(keys.filter((_, i) => i !== index))}
                  >
                    <X aria-hidden className="size-3.5" />
                  </Button>
                </div>
              ))}
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={freeTables.length === 0}
                  onClick={() => setKeys([...keys, { table: freeTables[0], key: "" }])}
                >
                  <Plus aria-hidden className="size-3.5" />
                  Add table key
                </Button>
              </div>
            </div>
          </div>

          {error && <p className="shrink-0 text-sm text-destructive">{error}</p>}
          <DialogFooter className="shrink-0">
            <Button variant="outline" type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving…" : mode === "create" ? "Add" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DeleteMappingButton({ mapping, label }: { mapping: AppUserRole; label: string }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleDelete() {
    setDeleting(true)
    setError(null)
    try {
      await send(`/api/rbac/app-user-roles/${encodeURIComponent(mapping.id)}`, "DELETE")
      setOpen(false)
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setError(null)
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" aria-label="Delete" title="Delete" />}>
        <Trash2 aria-hidden className="size-3.5 text-destructive" />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remove this role from the user?</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-admin-muted">
          {label} will no longer act as <span className="font-mono">{mapping.roleName}</span>. The group role itself
          isn&apos;t deleted.
        </p>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" type="button" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button variant="destructive" type="button" disabled={deleting} onClick={handleDelete}>
            {deleting ? "Removing…" : "Remove"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
