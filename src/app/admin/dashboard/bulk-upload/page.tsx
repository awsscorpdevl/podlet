"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { QueryProvider } from "@/app/admin/dashboard/_table/query-provider"
import { BulkUploadPage } from "./bulk-upload-page"

// TEMPORARY standalone page: the Excel bulk upload for any one bulk request
// of any chunk, by URL - e.g. /admin/dashboard/bulk-upload?b=students&r=create-with-class
// (new students, each placed in a class). The same BulkUploadPanel the
// table's own "Bulk create" dialog uses; this only gives a hand-authored
// bulk query (which no table button knows about yet) somewhere to live.
export default function Page() {
  return (
    <Suspense fallback={null}>
      <UploadPage />
    </Suspense>
  )
}

function UploadPage() {
  const params = useSearchParams()
  const backendId = params.get("b")
  const requestName = params.get("r")
  if (!backendId || !requestName)
    return <p className="p-6 text-sm text-admin-muted">Add ?b=&lt;table&gt;&amp;r=&lt;request&gt; to the address.</p>
  return (
    <QueryProvider>
      <BulkUploadPage key={`${backendId}.${requestName}`} backendId={backendId} requestName={requestName} />
    </QueryProvider>
  )
}
