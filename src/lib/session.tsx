"use client"

import { createContext, useContext } from "react"

// Who is signed in, as podlet-backend tells it (GET
// /api/auth/access-management/me). podlet is a static site now - it can't
// read the session itself; the backend owns it (an HttpOnly cookie the
// browser sends along). AdminShell asks once per page load and shares the
// answer with every page under it through useSession().

export interface MyRole {
  name: string
  // e.g. "Subject teacher" (from "subject_teacher").
  label: string
  // What it covers, readable: e.g. ["Maths · 5A (2026-2027)", ...].
  scopes: string[]
}

export interface SessionUser {
  id: string
  email: string
  accountType: string | null
  // The role a member works as right now (null: none picked, or the owner).
  activeRole: string | null
  // A member's roles ([] for the owner).
  roles: MyRole[]
  // The picked role's label - only when a member has more than one.
  workingAs: string | null
}

export const SIGNIN_PATH = "/admin/auth/access-control/signin"

export class SessionUnavailableError extends Error {}

/** The signed-in user, or null when nobody is. Throws if the backend can't answer. */
export async function fetchSession(): Promise<SessionUser | null> {
  let response: Response
  try {
    response = await fetch("/api/auth/access-management/me", { cache: "no-store" })
  } catch {
    throw new SessionUnavailableError("The school's server can't be reached. Check your connection and try again.")
  }
  const body = (await response.json().catch(() => null)) as { user?: SessionUser | null; error?: string } | null
  if (!response.ok) {
    throw new SessionUnavailableError(body?.error ?? "Couldn't check your sign-in. Try again in a moment.")
  }
  return body?.user ?? null
}

/** The sign-in page, coming back to where the visitor was. */
export function signinUrl(): string {
  const here = window.location.pathname + window.location.search
  return `${SIGNIN_PATH}?rd=${encodeURIComponent(here)}`
}

export const isOwner = (user: SessionUser) => user.accountType === "owner"

/** A member with several roles must pick one before working. */
export const mustPickRole = (user: SessionUser) => !isOwner(user) && user.roles.length > 1 && !user.activeRole

const SessionContext = createContext<SessionUser | null>(null)

export const SessionProvider = SessionContext.Provider

/** The signed-in user - only inside AdminShell, which waits for it. */
export function useSession(): SessionUser {
  const user = useContext(SessionContext)
  if (!user) throw new Error("useSession() is only for pages inside AdminShell")
  return user
}
