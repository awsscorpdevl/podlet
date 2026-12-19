"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { ChunkTable } from "@/app/admin/dashboard/_table/chunk-table"

// Any table by name, plain: /admin/dashboard/table?t=user (the "get" list,
// create/update/delete). A static site can't have a page per table name, so
// the name is in "?t=" instead of the path.
export default function Page() {
  return (
    <Suspense fallback={null}>
      <TablePage />
    </Suspense>
  )
}

function TablePage() {
  const backendId = useSearchParams().get("t")
  if (!backendId) return <p className="p-6 text-sm text-admin-muted">No table picked (add ?t=&lt;table&gt; to the address).</p>
  // Keyed by table so switching tables starts fresh.
  return <ChunkTable key={backendId} backendId={backendId} requestName="get" />
}
