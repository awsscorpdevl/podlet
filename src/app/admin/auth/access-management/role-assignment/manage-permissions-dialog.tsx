"use client"

import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { ShieldCheck } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { EmbeddedDataTable } from "./embedded-data-table"
import { escapeConditionLiteral } from "./client-conditions"
import { TableAccessFieldAccessDialog } from "./table-access-field-access-dialog"

// Opened from one role assignment's own row - a "second window" onto
// its TableAccess rows (the "table-access" chunk, scoped down to just
// this role assignment via a fixed, always-applied clientConditions
// filter - see EmbeddedDataTable's own "fixedClientCondition"), with
// the same "sync-access-permissions-records" action the standalone
// table-access page exposes, except the role assignment id is already
// known here (it's this very row), so there's nothing left to type in
// before running it.
export function ManagePermissionsDialog({ roleAssignmentId }: { roleAssignmentId: string }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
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
      // The sync can create and delete table-access rows, but the
      // embedded list below is its own independent query (EmbeddedData
      // Table's own "embedded-table-rows" cache) - nothing refetches it
      // on its own just because this fetch resolved.
      queryClient.invalidateQueries({ queryKey: ["embedded-table-rows", "table-access"] })
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setSyncing(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>
        <ShieldCheck aria-hidden className="size-3.5" />
        Manage Permissions
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-4xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>
            Permissions for role assignment <span className="font-mono">{roleAssignmentId}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" size="sm" disabled={syncing} onClick={handleSync}>
            {syncing ? "Syncing…" : "Sync Permissions"}
          </Button>
          {syncError && <p className="text-sm text-destructive">{syncError}</p>}
          {syncMessage && !syncError && <p className="text-sm text-admin-muted">{syncMessage}</p>}
        </div>

        <EmbeddedDataTable
          backendId="table-access"
          fixedClientCondition={`TA.roleAssignmentId = "${escapeConditionLiteral(roleAssignmentId)}"`}
          inlineEditable
          renderUpdateDialog={(row) => <TableAccessFieldAccessDialog row={row} />}
        />
      </DialogContent>
    </Dialog>
  )
}
