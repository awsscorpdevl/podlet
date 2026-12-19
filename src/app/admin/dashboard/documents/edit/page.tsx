"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { QueryProvider } from "@/app/admin/dashboard/_table/query-provider"
import { OWNER_ONLY_MESSAGE, useDocumentSession } from "../owner-session"
import { DocumentDesigner } from "./designer"

// Documents -> one document's designer: /admin/dashboard/documents/edit?id=<id>.
export default function Page() {
  return (
    <Suspense fallback={null}>
      <EditPage />
    </Suspense>
  )
}

function EditPage() {
  const id = useSearchParams().get("id")
  const { isOwner } = useDocumentSession()
  return (
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto max-w-7xl">
        {!isOwner ? (
          <p className="text-admin-muted">{OWNER_ONLY_MESSAGE}</p>
        ) : !id ? (
          <p className="text-admin-muted">No document picked.</p>
        ) : (
          <QueryProvider>
            <DocumentDesigner key={id} id={id} />
          </QueryProvider>
        )}
      </div>
    </div>
  )
}
