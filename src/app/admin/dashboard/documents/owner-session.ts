"use client"

import { isOwner, useSession } from "@/lib/session"

// The document pages are the owner's: designing, and for now printing too
// (a member's role has no grants on DocumentTemplates / DocumentPrints).
export function useDocumentSession(): { userId: string; isOwner: boolean } {
  const user = useSession()
  return { userId: user.id, isOwner: isOwner(user) }
}

export const OWNER_ONLY_MESSAGE = "Only the school's owner account can design and print documents for now."

/** Where one document is designed / printed (the id is in "?id=" - a static site has no page per id). */
export const editHref = (id: string) => `/admin/dashboard/documents/edit?id=${encodeURIComponent(id)}`
export const printHref = (id: string) => `/admin/dashboard/documents/print?id=${encodeURIComponent(id)}`
