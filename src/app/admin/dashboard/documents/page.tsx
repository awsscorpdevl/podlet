"use client"

import { QueryProvider } from "@/app/admin/dashboard/_table/query-provider"
import { DocumentsList } from "./documents-list"
import { OWNER_ONLY_MESSAGE, useDocumentSession } from "./owner-session"

// Documents: the printable templates (ID cards, certificates, receipts...).
// Each one is designed once, then printed for any rows picked.
export default function Page() {
  const { userId, isOwner } = useDocumentSession()
  return (
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto max-w-6xl">
      <h1 className="mb-4 text-xl sm:text-2xl font-bold text-admin-text">Documents</h1>
      {isOwner ? (
        <QueryProvider>
          <DocumentsList userId={userId} />
        </QueryProvider>
      ) : (
        <p className="text-admin-muted">{OWNER_ONLY_MESSAGE}</p>
      )}
      </div>
    </div>
  )
}
