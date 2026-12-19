"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2Icon } from "lucide-react"
import { fetchSession, isOwner, signinUrl, type SessionUser } from "@/lib/session"
import { RolePicker } from "./role-picker"

// /admin/choose-role: a member with more than one role (e.g. class teacher
// of 5A and subject teacher of Maths in 6B) picks which one they work as
// right now - every page then shows only that role's tables and rows, so
// the two are never mixed on one screen. AdminShell sends them here until
// they've picked; the "Working as" button brings them back to switch.
export default function Page() {
  const router = useRouter()
  const [user, setUser] = useState<SessionUser | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    fetchSession()
      .then((found) => {
        if (!found) router.replace(signinUrl())
        else if (isOwner(found)) router.replace("/admin/dashboard")
        else if (found.roles.length === 1 && !found.activeRole) router.replace("/admin/dashboard")
        else setUser(found)
      })
      .catch((error) => setProblem(error instanceof Error ? error.message : "Something went wrong."))
  }, [router])

  if (problem) {
    return <p className="flex min-h-svh items-center justify-center bg-admin-bg px-4 text-sm text-admin-text">{problem}</p>
  }
  if (!user) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-admin-bg" aria-busy>
        <Loader2Icon aria-label="Loading" className="size-6 animate-spin text-admin-muted" />
      </div>
    )
  }

  const roles = user.roles
  const current = user.activeRole

  return (
    <div className="flex min-h-svh items-start justify-center bg-admin-bg px-4 py-10 sm:items-center">
      <div className="w-full max-w-lg">
        <h1 className="text-xl font-bold text-admin-text sm:text-2xl">How are you working right now?</h1>
        <p className="mt-1 text-sm text-admin-muted">
          You have more than one role. Pick one - you&apos;ll see only its classes and students. You can switch any time
          from &quot;Working as&quot; at the top.
        </p>
        {roles.length === 0 ? (
          <p className="mt-6 rounded-xl border border-admin-border bg-admin-surface px-4 py-6 text-center text-sm text-admin-muted">
            You don&apos;t have a role yet - ask the school&apos;s admin to give you one.
          </p>
        ) : (
          <RolePicker roles={roles} current={current} />
        )}
      </div>
    </div>
  )
}
