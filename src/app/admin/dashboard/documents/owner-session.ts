import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"

// The document pages are the owner's: designing, and for now printing too
// (a member's role has no grants on DocumentTemplates / DocumentPrints).
export async function documentSession(): Promise<{ userId: string; isOwner: boolean }> {
  const sessionId = (await cookies()).get(SESSION_COOKIE_NAME)?.value
  const session = sessionId
    ? await getSession(sessionId).catch((error) => {
        if (error instanceof SessionStoreUnavailableError) return null
        throw error
      })
    : null
  if (!session) redirect("/admin/auth/access-control/signin")
  return { userId: session.userId, isOwner: session.userAccountType === "owner" }
}

export const OWNER_ONLY_MESSAGE = "Only the school's owner account can design and print documents for now."
