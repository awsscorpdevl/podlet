"use client"

import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { EmbeddedDataTable } from "../embedded-data-table"
import { escapeConditionLiteral } from "../client-conditions"
import { TableAccessFieldAccessDialog } from "../table-access-field-access-dialog"

// The actual "manage permissions" content for one role assignment - used
// to live inside ManagePermissionsDialog's own modal, moved to a full
// page instead (this file is that page's one client island: the Sync
// button plus the inline-editable table-access list, which needs
// react-query/client state the server-rendered page.tsx around it can't
// hold).
export function TableAccessPermissionsClient({ roleAssignmentId }: { roleAssignmentId: string }) {
  const queryClient = useQueryClient()
  const [syncing, setSyncing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [syncMessage, setSyncMessage] = useState<string | null>(null)

  async function handleSync() {
    setSyncing(true)
    setSyncError(null)
    setSyncMessage(null)
    try {
      const res = await fetch(`/api/dynamic-api/table-access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestName: "sync-access-permissions-records",
          userId: "demo-user",
          roleAssignmentId,
        }),
      })
      const body = await res.json()
      if (!res.ok) {
        throw new Error(body?.error ?? "Request failed")
      }
      setSyncMessage("Synced.")
      // The sync can create and delete table-access rows, but the list
      // below is its own independent query (EmbeddedDataTable's own
      // "embedded-table-rows" cache) - nothing refetches it on its own
      // just because this fetch resolved.
      queryClient.invalidateQueries({ queryKey: ["embedded-table-rows", "table-access"] })
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" disabled={syncing} onClick={handleSync}>
          {syncing ? "Syncing…" : "Sync Permissions"}
        </Button>
        {syncError && <p className="text-sm text-destructive">{syncError}</p>}
        {syncMessage && !syncError && <p className="text-sm text-admin-muted">{syncMessage}</p>}
      </div>

      <EmbeddedDataTable
        backendId="table-access"
        fixedClientCondition={`TA.roleAssignmentId = "${escapeConditionLiteral(roleAssignmentId)}"`}
        createInitialValues={{ roleAssignmentId }}
        inlineEditable
        renderUpdateDialog={(row) => <TableAccessFieldAccessDialog row={row} />}
      />
    </div>
  )
}
