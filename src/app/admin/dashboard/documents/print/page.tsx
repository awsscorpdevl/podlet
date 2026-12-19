"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { QueryProvider } from "@/app/admin/dashboard/_table/query-provider"
import { OWNER_ONLY_MESSAGE, useDocumentSession } from "../owner-session"
import { DocumentPrinter } from "./printer"

// Documents -> print one document for picked rows: /admin/dashboard/documents/print?id=<id>.
export default function Page() {
  return (
    <Suspense fallback={null}>
      <PrintPage />
    </Suspense>
  )
}

function PrintPage() {
  const id = useSearchParams().get("id")
  const { userId, isOwner } = useDocumentSession()
  return (
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto max-w-6xl">
        {!isOwner ? (
          <p className="text-admin-muted">{OWNER_ONLY_MESSAGE}</p>
        ) : !id ? (
          <p className="text-admin-muted">No document picked.</p>
        ) : (
          <QueryProvider>
            <DocumentPrinter key={id} id={id} userId={userId} />
          </QueryProvider>
        )}
      </div>
    </div>
  )
}
