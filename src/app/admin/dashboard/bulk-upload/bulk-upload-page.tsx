"use client"

import { useState } from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import { fetchChunkMetadata } from "@/app/admin/dashboard/_table/chunk-metadata"
import { BulkUploadPanel } from "@/app/admin/dashboard/_table/bulk-upload-panel"

export function BulkUploadPage({ backendId, requestName }: { backendId: string; requestName: string }) {
  const [lastCreated, setLastCreated] = useState<number | null>(null)
  const { data: metadata, isPending, error } = useQuery({
    queryKey: ["chunk-meta", backendId],
    queryFn: () => fetchChunkMetadata(backendId),
  })

  const description = metadata?.bulkQueries?.[requestName]
  // Covers this chunk's own canCreate AND every other chunk the request
  // also writes (e.g. student-class for "create-with-class").
  const deniedOn = metadata?.queries?.[requestName]?.alsoRequires.filter((requirement) => !requirement.allowed) ?? []
  const allowed = metadata?.queries?.[requestName]?.allowed ?? metadata?.permissions?.canCreate !== false
  // Each column's real Postgres type, for date handling - a column the
  // chunk's own table doesn't have (e.g. "academicClassId" on a students
  // upload) is treated as plain text.
  const dataTypes = Object.fromEntries((metadata?.columns ?? []).map((column) => [column.column, column.dataType]))
  const enumValues = Object.fromEntries(
    (metadata?.columns ?? []).filter((column) => column.enumValues).map((column) => [column.column, column.enumValues!])
  )

  return (
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-admin-text">
            Bulk upload: <span className="font-mono">{backendId}</span> /{" "}
            <span className="font-mono">{requestName}</span>
          </h1>
          <p className="text-sm text-admin-muted">
            Temporary page.{" "}
            <Link href={`/admin/dashboard/table?t=${encodeURIComponent(backendId)}`} className="text-admin-primary-strong hover:underline">
              Back to the {backendId} table
            </Link>
          </p>
        </div>

        {isPending && <p className="text-sm text-admin-muted">Loading…</p>}
        {Boolean(error) && <p className="text-sm text-destructive">{error instanceof Error ? error.message : "Failed to load."}</p>}
        {!isPending && !error && !description && (
          <p className="rounded-xl border border-admin-border bg-admin-surface px-4 py-6 text-center text-admin-muted">
            &quot;{backendId}&quot; has no bulk request named &quot;{requestName}&quot;.
          </p>
        )}
        {description && !allowed && (
          <p className="rounded-xl border border-admin-border bg-admin-surface px-4 py-6 text-center text-admin-muted">
            You don&apos;t have permission to use this upload
            {deniedOn.length > 0
              ? ` - it also needs ${deniedOn.map((requirement) => `${requirement.capability} on ${requirement.chunk}`).join(", ")}`
              : ` - it needs permission to create ${backendId} records`}
            .
          </p>
        )}

        {lastCreated !== null && (
          <p className="rounded-lg border border-admin-border bg-admin-primary-soft px-3 py-2 text-sm text-admin-text">
            Created {lastCreated} record{lastCreated === 1 ? "" : "s"}. Upload another sheet below, or{" "}
            <Link href={`/admin/dashboard/table?t=${encodeURIComponent(backendId)}`} className="text-admin-primary-strong hover:underline">
              view the table
            </Link>
            .
          </p>
        )}

        {description && allowed && (
          <div className="flex flex-col rounded-xl border border-admin-border bg-admin-surface p-4">
            <BulkUploadPanel
              backendId={backendId}
              requestName={requestName}
              description={description}
              dataTypes={dataTypes}
              enumValues={enumValues}
              onDone={setLastCreated}
            />
          </div>
        )}
      </div>
    </div>
  )
}
