"use client"

import { useQuery } from "@tanstack/react-query"
import { TableDetailsDialog, type TableInfo } from "./table-details-dialog"

// Team -> Tables: every table in the database with its columns, from
// /api/rbac/tables (owner only). One row per table; the eye button opens a
// dialog with all of that table's columns and each group role's
// permissions on it (see table-details-dialog.tsx).

async function fetchTables(): Promise<TableInfo[]> {
  const res = await fetch("/api/rbac/tables", { cache: "no-store" })
  const body = await res.json()
  if (!res.ok) {
    throw new Error(body?.error ?? "Request failed")
  }
  return body.tables
}

export function TablesOverview() {
  const { data: tables, error } = useQuery({ queryKey: ["rbac-tables"], queryFn: fetchTables })

  return (
    <div className="min-h-svh bg-admin-bg p-6">
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        <div>
          <h1 className="text-2xl font-bold text-admin-text">Tables</h1>
          <p className="text-sm text-admin-muted">Every table in the database, with its columns.</p>
        </div>

        <div className="overflow-x-auto rounded-xl border border-admin-border bg-admin-surface">
          <table className="w-full text-left text-sm">
            <thead className="bg-admin-surface-soft text-xs text-admin-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Table</th>
                <th className="px-4 py-2 font-medium">Columns</th>
                <th className="px-4 py-2 font-medium">Column names and types</th>
                <th className="w-20 px-4 py-2 text-right font-medium">Details</th>
              </tr>
            </thead>
            <tbody>
              {error ? (
                <MessageRow className="text-destructive">{error.message}</MessageRow>
              ) : !tables ? (
                <MessageRow>Loadingâ€¦</MessageRow>
              ) : tables.length === 0 ? (
                <MessageRow>No tables found.</MessageRow>
              ) : (
                tables.map((table) => (
                  <tr key={table.name} className="border-t border-admin-border align-top">
                    <td className="px-4 py-2 font-mono text-admin-text">{table.name}</td>
                    <td className="px-4 py-2 text-admin-text">{table.columns.length}</td>
                    {/* A one-line preview; the full list is in the details dialog. */}
                    <td className="max-w-md truncate px-4 py-2 text-xs text-admin-muted" title={columnSummary(table)}>
                      {columnSummary(table)}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <TableDetailsDialog table={table} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

function columnSummary(table: TableInfo): string {
  return table.columns.map((column) => `${column.name} (${column.type})`).join(", ")
}

function MessageRow({ children, className = "text-admin-muted" }: { children: React.ReactNode; className?: string }) {
  return (
    <tr>
      <td colSpan={4} className={`px-4 py-8 text-center text-sm ${className}`}>
        {children}
      </td>
    </tr>
  )
}

