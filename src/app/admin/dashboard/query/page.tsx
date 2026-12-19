"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { QueryProvider } from "@/app/admin/dashboard/_table/query-provider"
import { QueryResultPage } from "./query-result-page"

// TEMPORARY standalone page: runs one "get"-style request of any chunk and
// shows what comes back - e.g. /admin/dashboard/query?b=enrollments&r=get-with-details.
// Made for checking what a member's group role lets them see: the rows, or
// the error Postgres refused it with.
export default function Page() {
  return (
    <Suspense fallback={null}>
      <QueryPage />
    </Suspense>
  )
}

function QueryPage() {
  const params = useSearchParams()
  const backendId = params.get("b")
  const requestName = params.get("r")
  if (!backendId || !requestName)
    return <p className="p-6 text-sm text-admin-muted">Add ?b=&lt;table&gt;&amp;r=&lt;request&gt; to the address.</p>
  return (
    <QueryProvider>
      <QueryResultPage key={`${backendId}.${requestName}`} backendId={backendId} requestName={requestName} />
    </QueryProvider>
  )
}
