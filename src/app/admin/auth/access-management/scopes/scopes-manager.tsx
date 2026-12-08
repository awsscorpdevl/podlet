"use client"

import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Save, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { RowPicker } from "./row-picker"

// Scopes: per root table, which of its rows each user gets while acting as
// a role. Roles themselves (and their permissions / row policies) are made
// by the admin in orchestration's Access page - here they're only picked.
// Everything goes through /api/rbac/scopes and /api/rbac/roles (read only),
// owner only.

interface Role {
  name: string
  createdHere: boolean
  memberCount: number
}

interface Scope {
  role: string
  userId: string
  username: string | null
  email: string | null
  rootTable: string
  ids: string[]
}

interface ScopeOptions {
  rbacEnabled: boolean
  users: { id: string; username: string | null; email: string | null }[]
  rootTables: string[]
}

const inputClass =
  "rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    cache: "no-store",
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
  })
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error(body?.error ?? `Request failed (${res.status})`)
  }
  return body as T
}

function userLabel(user: { id: string; username: string | null; email: string | null }) {
  return [user.username ?? user.email, user.id].filter(Boolean).join(" · ")
}

export function ScopesManager() {
  return (
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto flex max-w-5xl flex-col gap-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-admin-text">Scopes</h1>
          <p className="text-sm text-admin-muted">
            A scope says which rows of a table (e.g. which classes) a user gets while acting as a role. Roles, and what
            each may do on each table, are created by the admin in orchestration&apos;s Access page.
          </p>
        </div>
        <ScopesSection />
      </div>
    </div>
  )
}

// ---------------- Scopes ----------------

function ScopesSection() {
  const queryClient = useQueryClient()
  const [rootTable, setRootTable] = useState("")
  const { data: options } = useQuery({
    queryKey: ["rbac-scope-options"],
    queryFn: () => api<ScopeOptions>("/api/rbac/scopes/options"),
  })
  const { data: roles } = useQuery({
    queryKey: ["rbac-roles"],
    queryFn: () => api<{ roles: Role[] }>("/api/rbac/roles").then((b) => b.roles),
  })
  const { data: scopes, error } = useQuery({
    queryKey: ["rbac-scopes", rootTable],
    queryFn: () => api<{ scopes: Scope[] }>(`/api/rbac/scopes?rootTable=${encodeURIComponent(rootTable)}`).then((b) => b.scopes),
    enabled: Boolean(rootTable) && options?.rbacEnabled === true,
  })

  const [role, setRole] = useState("")
  const [userId, setUserId] = useState("")
  const [picked, setPicked] = useState<{ id: string; label: string | null }[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  // The picker edits this user's scope in this role: their rows start
  // ticked, unticking one removes it on Save. Re-seeded whenever the table,
  // role or user changes (once the scopes have loaded).
  const existingIds = (role && userId && scopes?.find((s) => s.role === role && s.userId === userId)?.ids) || []
  const seedKey = scopes && role && userId ? `${rootTable}|${role}|${userId}` : ""
  const [seededFor, setSeededFor] = useState("")
  if (seedKey !== seededFor) {
    setSeededFor(seedKey)
    setPicked(seedKey ? existingIds.map((id) => ({ id, label: null })) : [])
  }
  const pickedIds = new Set(picked.map((row) => row.id))
  const toAdd = picked.filter((row) => !existingIds.includes(row.id)).map((row) => row.id)
  const toRemove = existingIds.filter((id) => !pickedIds.has(id))

  // Adds the newly ticked rows and removes the unticked ones, in one go.
  async function saveScope() {
    setBusy(true)
    setMessage(null)
    try {
      const body = { role, userId, rootTable }
      if (toAdd.length > 0) await api("/api/rbac/scopes", { method: "POST", body: JSON.stringify({ ...body, ids: toAdd }) })
      if (toRemove.length > 0) {
        await api("/api/rbac/scopes/remove", { method: "POST", body: JSON.stringify({ ...body, ids: toRemove }) })
      }
      const parts = [
        toAdd.length > 0 ? `added ${toAdd.length}` : "",
        toRemove.length > 0 ? `removed ${toRemove.length}` : "",
      ].filter(Boolean)
      setMessage({
        ok: true,
        text: `${userId} as ${role}: ${parts.join(", ")} - now ${picked.length} ${rootTable} row(s).`,
      })
      // Once the saved scope has been read back, the picker re-seeds from it.
      await queryClient.invalidateQueries({ queryKey: ["rbac-scopes"] })
      setSeededFor("")
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Request failed" })
    } finally {
      setBusy(false)
    }
  }

  async function change(path: "/api/rbac/scopes" | "/api/rbac/scopes/remove", body: object, done: string) {
    setBusy(true)
    setMessage(null)
    try {
      await api(path, { method: "POST", body: JSON.stringify(body) })
      setMessage({ ok: true, text: done })
      await queryClient.invalidateQueries({ queryKey: ["rbac-scopes"] })
      // A row removed in the table above leaves the picker too.
      setSeededFor("")
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Request failed" })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-admin-border bg-admin-surface p-4">
      <div>
        <h2 className="text-lg font-semibold text-admin-text">Scopes</h2>
        <p className="text-sm text-admin-muted">
          Pick a root table (e.g. Courses), then give a user some of its rows in a role. Only tables the
          orchestration admin has made scope roots (with an &quot;in scope of&quot; row policy) are listed - those
          policies then show the user only data linked to the rows you give.
        </p>
      </div>

      {options && !options.rbacEnabled ? (
        <p className="rounded-lg border border-admin-border bg-admin-surface-soft px-3 py-2 text-sm text-admin-muted">
          RBAC isn&apos;t enabled for this database yet. Enable it in orchestration&apos;s Access page, then come back
          to manage scopes.
        </p>
      ) : options && options.rootTables.length === 0 ? (
        <p className="rounded-lg border border-admin-border bg-admin-surface-soft px-3 py-2 text-sm text-admin-muted">
          No scope root tables yet. The orchestration admin creates one by adding an &quot;in scope of&quot; row policy
          on orchestration&apos;s Access page - that table then shows up here.
        </p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm text-admin-text">
            Root table
            <select
              value={rootTable}
              onChange={(event) => {
                setRootTable(event.target.value)
                setPicked([])
                setMessage(null)
              }}
              className={`${inputClass} font-mono`}
            >
              <option value="">Pick a table…</option>
              {(options?.rootTables ?? []).map((table) => (
                <option key={table} value={table}>
                  {table}
                </option>
              ))}
            </select>
          </label>

          {rootTable && (
            <>
              <div className="overflow-x-auto rounded-lg border border-admin-border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-admin-surface-soft text-xs text-admin-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">Role</th>
                      <th className="px-4 py-2 font-medium">User</th>
                      <th className="px-4 py-2 font-medium">{rootTable} rows</th>
                    </tr>
                  </thead>
                  <tbody>
                    {error ? (
                      <MessageRow colSpan={3} className="text-destructive">
                        {error.message}
                      </MessageRow>
                    ) : !scopes ? (
                      <MessageRow colSpan={3}>Loading…</MessageRow>
                    ) : scopes.length === 0 ? (
                      <MessageRow colSpan={3}>No scopes on {rootTable} yet.</MessageRow>
                    ) : (
                      scopes.map((scope) => (
                        <tr key={`${scope.role}:${scope.userId}`} className="border-t border-admin-border align-top">
                          <td className="px-4 py-2 font-mono text-admin-text">{scope.role}</td>
                          <td className="px-4 py-2 text-admin-text">
                            {scope.username ?? scope.email ?? "-"}
                            <span className="block font-mono text-xs text-admin-muted">{scope.userId}</span>
                          </td>
                          <td className="px-4 py-2">
                            <div className="flex flex-wrap gap-1.5">
                              {scope.ids.map((id) => (
                                <span
                                  key={id}
                                  className="inline-flex items-center gap-1 rounded border border-admin-border bg-admin-surface-soft px-1.5 py-0.5 font-mono text-xs text-admin-text"
                                >
                                  {id}
                                  <button
                                    type="button"
                                    aria-label={`Remove ${id}`}
                                    disabled={busy}
                                    onClick={() =>
                                      change(
                                        "/api/rbac/scopes/remove",
                                        { role: scope.role, userId: scope.userId, rootTable, ids: [id] },
                                        `${id} removed from ${scope.userId}'s ${scope.role} scope.`
                                      )
                                    }
                                  >
                                    <X aria-hidden className="size-3 text-admin-muted hover:text-destructive" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col gap-2 rounded-lg border border-admin-border px-3 py-3">
                <span className="text-xs font-medium text-admin-muted">
                  A user&apos;s rows of {rootTable} in a role - pick both, then tick or untick rows
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <select value={role} onChange={(event) => setRole(event.target.value)} aria-label="Role" className={`${inputClass} font-mono`}>
                    <option value="">Role…</option>
                    {(roles ?? []).map((r) => (
                      <option key={r.name} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  {roles && roles.length === 0 && (
                    <span className="text-xs text-admin-muted">
                      No roles yet - the admin creates them in orchestration&apos;s Access page.
                    </span>
                  )}
                  <select value={userId} onChange={(event) => setUserId(event.target.value)} aria-label="User" className={inputClass}>
                    <option value="">User…</option>
                    {(options?.users ?? []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {userLabel(u)}
                      </option>
                    ))}
                  </select>
                </div>
                {/* Keyed by table so its search and page start fresh per table. */}
                <RowPicker key={rootTable} rootTable={rootTable} value={picked} onChange={setPicked} />
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    size="sm"
                    disabled={busy || !role || !userId || (toAdd.length === 0 && toRemove.length === 0)}
                    onClick={saveScope}
                  >
                    <Save aria-hidden className="size-3.5" />
                    Save scope
                  </Button>
                  {role && userId && (
                    <span className="text-xs text-admin-muted">
                      {toAdd.length === 0 && toRemove.length === 0
                        ? existingIds.length > 0
                          ? `No changes - ${existingIds.length} row(s) assigned.`
                          : "Nothing assigned yet - tick rows to add."
                        : [
                            toAdd.length > 0 ? `+${toAdd.length} to add` : "",
                            toRemove.length > 0 ? `\u2212${toRemove.length} to remove` : "",
                          ]
                            .filter(Boolean)
                            .join(" \u00b7 ")}
                    </span>
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}

      {message && <p className={`text-sm ${message.ok ? "text-admin-muted" : "text-destructive"}`}>{message.text}</p>}
    </section>
  )
}

function MessageRow({
  children,
  colSpan,
  className = "text-admin-muted",
}: {
  children: React.ReactNode
  colSpan: number
  className?: string
}) {
  return (
    <tr>
      <td colSpan={colSpan} className={`px-4 py-6 text-center text-sm ${className}`}>
        {children}
      </td>
    </tr>
  )
}
