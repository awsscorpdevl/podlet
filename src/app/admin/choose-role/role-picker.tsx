"use client"

import { useState } from "react"
import Link from "next/link"
import { CheckIcon, ChevronRightIcon, Loader2Icon } from "lucide-react"
import type { MyRole } from "@/lib/rbac/my-roles"

// One big card per role, what it covers listed on it. Tapping one saves it
// as the role to work as, then reloads the whole app into it - nothing from
// the other role (cached lists, open forms) carries over.

const SHOWN = 4

export function RolePicker({ roles, current }: { roles: MyRole[]; current: string | null }) {
  const [saving, setSaving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function pick(role: string) {
    if (role === current) {
      window.location.assign("/admin/dashboard")
      return
    }
    setSaving(role)
    setError(null)
    try {
      const response = await fetch("/api/auth/access-management/role", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      })
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error ?? "Couldn't switch")
      }
      // A full load, not router.push: every cached list is dropped.
      window.location.assign("/admin/dashboard")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't switch")
      setSaving(null)
    }
  }

  return (
    <div className="mt-6 flex flex-col gap-3">
      {roles.map((role) => {
        const isCurrent = role.name === current
        const more = role.scopes.length - SHOWN
        return (
          <button
            key={role.name}
            type="button"
            disabled={saving !== null}
            onClick={() => pick(role.name)}
            className={`flex w-full items-center gap-3 rounded-xl border bg-admin-surface p-4 text-left transition-colors hover:bg-admin-surface-soft disabled:opacity-60 ${
              isCurrent ? "border-admin-primary ring-1 ring-admin-primary" : "border-admin-border"
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold text-admin-text">{role.label}</span>
                {isCurrent && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-admin-primary-soft px-2 py-0.5 text-[11px] font-medium text-admin-primary-strong">
                    <CheckIcon className="size-3" /> Now
                  </span>
                )}
              </div>
              {role.scopes.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {role.scopes.slice(0, SHOWN).map((scope, i) => (
                    <span
                      key={`${scope}-${i}`}
                      className="max-w-full truncate rounded-full bg-admin-surface-soft px-2.5 py-0.5 text-xs text-admin-text"
                    >
                      {scope}
                    </span>
                  ))}
                  {more > 0 && <span className="px-1 py-0.5 text-xs text-admin-muted">+{more} more</span>}
                </div>
              )}
            </div>
            {saving === role.name ? (
              <Loader2Icon className="size-5 shrink-0 animate-spin text-admin-muted" />
            ) : (
              <ChevronRightIcon className="size-5 shrink-0 text-admin-muted" />
            )}
          </button>
        )
      })}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {current && (
        <Link href="/admin/dashboard" className="mt-1 self-center text-sm text-admin-muted hover:text-admin-text">
          Cancel - stay as I am
        </Link>
      )}
    </div>
  )
}
