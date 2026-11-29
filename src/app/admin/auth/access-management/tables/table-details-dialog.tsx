"use client"

import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Eye, KeyRound, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"

// The eye button on a Tables row: the table's columns, and - for a chosen
// group role - what it may do on this table. Create/Delete are for whole
// rows; Read/Update are ticked per column; row rules limit which rows.
// Nothing changes until Save, which sends one PUT
// /api/rbac/tables/[table]/permissions.

export interface TableColumn {
  name: string
  type: string
  nullable: boolean
  primaryKey: boolean
}

export interface TableInfo {
  name: string
  columns: TableColumn[]
}

interface ColumnPermission {
  canRead: boolean
  canUpdate: boolean
}

type PolicyCommand = "SELECT" | "INSERT" | "UPDATE" | "DELETE"
type PolicyOperator = "equals" | "not_equals" | "one_of" | "is_current_user"

interface RowPolicy {
  id?: string // unset for a rule added but not saved yet
  commands: PolicyCommand[] // the actions this rule applies to
  column: string
  operator: PolicyOperator
  values: string[]
}

interface RolePermissions {
  role: string
  canCreate: boolean
  canDelete: boolean
  columns: Record<string, ColumnPermission>
  rowPolicies: RowPolicy[]
}

// What the editor works on: one role's permissions plus the table's
// row-level security switch (shared by every role, saved with them).
type Draft = RolePermissions & { rlsEnabled: boolean }

// In this order everywhere.
const COMMAND_LABELS: Record<PolicyCommand, string> = {
  SELECT: "Read",
  UPDATE: "Update",
  DELETE: "Delete",
  INSERT: "Create",
}
const COMMANDS = Object.keys(COMMAND_LABELS) as PolicyCommand[]
const OPERATOR_LABELS: Record<PolicyOperator, string> = {
  equals: "equals",
  not_equals: "does not equal",
  one_of: "is one of",
  // Compared with app.user_id, which the code running the query sets to the
  // signed-in user's id (see lib/rbac/as-group-role.ts) - no value to type.
  is_current_user: "is the current user",
}

const inputClass =
  "rounded border border-admin-border bg-admin-surface px-2 py-1 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"

async function fetchPermissions(table: string): Promise<{ rlsEnabled: boolean; roles: RolePermissions[] }> {
  const res = await fetch(`/api/rbac/tables/${encodeURIComponent(table)}/permissions`, { cache: "no-store" })
  const body = await res.json()
  if (!res.ok) {
    throw new Error(body?.error ?? "Request failed")
  }
  return body
}

export function TableDetailsDialog({ table }: { table: TableInfo }) {
  const [open, setOpen] = useState(false)
  // Only fetched while the dialog is open.
  const { data, error } = useQuery({
    queryKey: ["rbac-table-permissions", table.name],
    queryFn: () => fetchPermissions(table.name),
    enabled: open,
  })
  const roles = data?.roles
  const [selectedRole, setSelectedRole] = useState("")
  const role = roles?.find((r) => r.role === selectedRole) ?? roles?.[0]

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" aria-label={`Show columns of ${table.name}`} title="Show columns" />
        }
      >
        <Eye aria-hidden className="size-3.5" />
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>
            <span className="font-mono">{table.name}</span> - {table.columns.length} column
            {table.columns.length === 1 ? "" : "s"}
          </DialogTitle>
        </DialogHeader>

        <div className="flex shrink-0 flex-wrap items-center gap-2 text-sm">
          <label htmlFor={`role-${table.name}`} className="text-admin-muted">
            Permissions for group role
          </label>
          {error ? (
            <span className="text-destructive">{error.message}</span>
          ) : !roles ? (
            <span className="text-admin-muted">Loading…</span>
          ) : roles.length === 0 ? (
            <span className="text-admin-muted">No group roles yet - create one under Team → Group Roles.</span>
          ) : (
            <select
              id={`role-${table.name}`}
              value={role?.role}
              onChange={(event) => setSelectedRole(event.target.value)}
              className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 font-mono text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"
            >
              {roles.map((r) => (
                <option key={r.role} value={r.role}>
                  {r.role}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Keyed by role, so switching role starts the editor from that
            role's saved permissions. */}
        {role && data ? (
          <PermissionsEditor
            key={role.role}
            table={table}
            saved={{ ...role, rlsEnabled: data.rlsEnabled }}
            onClose={() => setOpen(false)}
          />
        ) : (
          <ColumnsTable table={table} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function ColumnsTable({ table, permission }: { table: TableInfo; permission?: PermissionColumnsProps }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-admin-border">
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-admin-surface-soft text-xs text-admin-muted">
          <tr>
            <th className="px-3 py-2 font-medium">Column</th>
            <th className="px-3 py-2 font-medium">Type</th>
            <th className="px-3 py-2 font-medium">Required</th>
            {permission &&
              (["canRead", "canUpdate"] as const).map((key) => (
                <th key={key} className="w-20 px-3 py-2 text-center font-medium">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={table.columns.every((column) => permission.columns[column.name][key])}
                      onChange={(event) => permission.setAll(key, event.target.checked)}
                      aria-label={`${key === "canRead" ? "Read" : "Update"} all columns`}
                    />
                    {key === "canRead" ? "Read" : "Update"}
                  </label>
                </th>
              ))}
          </tr>
        </thead>
        <tbody>
          {table.columns.map((column) => (
            <tr key={column.name} className="border-t border-admin-border">
              <td className="px-3 py-1.5 font-mono text-admin-text">
                <span className="inline-flex items-center gap-1.5">
                  {column.name}
                  {column.primaryKey && <KeyRound aria-label="Primary key" className="size-3 text-admin-primary-strong" />}
                </span>
              </td>
              <td className="px-3 py-1.5 text-admin-muted">{column.type}</td>
              <td className="px-3 py-1.5 text-admin-muted">{column.nullable ? "No" : "Yes"}</td>
              {permission &&
                (["canRead", "canUpdate"] as const).map((key) => (
                  <td key={key} className="px-3 py-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={permission.columns[column.name][key]}
                      onChange={(event) => permission.set(column.name, key, event.target.checked)}
                      aria-label={`${key === "canRead" ? "Read" : "Update"} ${column.name}`}
                    />
                  </td>
                ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

interface PermissionColumnsProps {
  columns: Record<string, ColumnPermission>
  set: (column: string, key: keyof ColumnPermission, value: boolean) => void
  setAll: (key: keyof ColumnPermission, value: boolean) => void
}

function PermissionsEditor({ table, saved, onClose }: { table: TableInfo; saved: Draft; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<Draft>(saved)
  const [tab, setTab] = useState<"columns" | "rows">("columns")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedMessage, setSavedMessage] = useState(false)
  const changed = JSON.stringify(draft) !== JSON.stringify(saved)

  function edit(next: Draft) {
    setDraft(next)
    setSavedMessage(false)
  }

  const permission: PermissionColumnsProps = {
    columns: draft.columns,
    set: (column, key, value) =>
      edit({ ...draft, columns: { ...draft.columns, [column]: { ...draft.columns[column], [key]: value } } }),
    setAll: (key, value) =>
      edit({
        ...draft,
        columns: Object.fromEntries(
          Object.entries(draft.columns).map(([column, flags]) => [column, { ...flags, [key]: value }])
        ),
      }),
  }

  async function handleSave() {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/rbac/tables/${encodeURIComponent(table.name)}/permissions`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: draft.role,
          canCreate: draft.canCreate,
          canDelete: draft.canDelete,
          columns: draft.columns,
          rowPolicies: draft.rowPolicies.map(({ id, commands, column, operator, values }) => ({
            id,
            commands,
            column,
            operator,
            values,
          })),
          rlsEnabled: draft.rlsEnabled,
        }),
      })
      const body = await res.json()
      if (!res.ok) {
        throw new Error(body?.error ?? "Request failed")
      }
      // The saved state, now with names for the new rules.
      setDraft({ ...body.permissions, rlsEnabled: body.rlsEnabled })
      setSavedMessage(true)
      await queryClient.invalidateQueries({ queryKey: ["rbac-table-permissions", table.name] })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="flex shrink-0 gap-1 border-b border-admin-border text-sm">
        {(
          [
            ["columns", "Columns"],
            ["rows", `Row rules (${draft.rowPolicies.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-3 py-1.5 ${
              tab === key ? "border-admin-primary text-admin-text" : "border-transparent text-admin-muted hover:text-admin-text"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "columns" ? (
        <>
          <div className="flex shrink-0 flex-wrap items-center gap-4 rounded-lg border border-admin-border bg-admin-surface-soft px-3 py-2 text-sm text-admin-text">
            <span className="text-xs text-admin-muted">Whole rows:</span>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={draft.canCreate}
                onChange={(event) => edit({ ...draft, canCreate: event.target.checked })}
              />
              Create rows
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={draft.canDelete}
                onChange={(event) => edit({ ...draft, canDelete: event.target.checked })}
              />
              Delete rows
            </label>
            <span className="text-xs text-admin-muted">Read and Update are per column, below.</span>
          </div>
          <ColumnsTable table={table} permission={permission} />
        </>
      ) : (
        <RowRulesEditor table={table} draft={draft} onChange={edit} />
      )}

      {error && <p className="shrink-0 text-sm text-destructive">{error}</p>}
      {savedMessage && !changed && (
        <p className="shrink-0 text-sm text-admin-text">
          Saved permissions for <span className="font-mono">{saved.role}</span>.
        </p>
      )}

      <DialogFooter className="shrink-0">
        <Button variant="outline" type="button" onClick={onClose}>
          Close
        </Button>
        <Button variant="outline" type="button" disabled={!changed || saving} onClick={() => edit(saved)}>
          Reset
        </Button>
        <Button type="button" disabled={!changed || saving} onClick={handleSave}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </>
  )
}

// The "Row rules" tab: the table-wide on/off switch, this role's rules
// (each removable), and a form to add one. All of it is part of the same
// draft - saved with the Save button like everything else.
function RowRulesEditor({ table, draft, onChange }: { table: TableInfo; draft: Draft; onChange: (next: Draft) => void }) {
  const [commands, setCommands] = useState<PolicyCommand[]>(["SELECT"])
  const [column, setColumn] = useState(table.columns[0]?.name ?? "")
  const [operator, setOperator] = useState<PolicyOperator>("equals")
  const [valuesText, setValuesText] = useState("")
  const [formError, setFormError] = useState<string | null>(null)

  function addRule(event: React.FormEvent) {
    event.preventDefault()
    // "is one of" takes a comma-separated list, "is the current user" none,
    // the others one value.
    const values =
      operator === "is_current_user"
        ? []
        : (operator === "one_of" ? valuesText.split(",") : [valuesText]).map((v) => v.trim()).filter(Boolean)
    if (values.length === 0 && operator !== "is_current_user") {
      setFormError("Enter a value.")
      return
    }
    if (commands.length === 0) {
      setFormError("Tick at least one action the rule applies to.")
      return
    }
    setFormError(null)
    setValuesText("")
    onChange({ ...draft, rowPolicies: [...draft.rowPolicies, { commands, column, operator, values }] })
  }

  function setRuleCommands(index: number, next: PolicyCommand[]) {
    onChange({
      ...draft,
      rowPolicies: draft.rowPolicies.map((policy, i) => (i === index ? { ...policy, commands: next } : policy)),
    })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      <label className="flex shrink-0 cursor-pointer items-start gap-2 rounded-lg border border-admin-border bg-admin-surface-soft px-3 py-2 text-sm text-admin-text">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={draft.rlsEnabled}
          onChange={(event) => onChange({ ...draft, rlsEnabled: event.target.checked })}
        />
        <span>
          Row rules are <strong>{draft.rlsEnabled ? "on" : "off"}</strong> for <span className="font-mono">{table.name}</span>
          <span className="block text-xs text-admin-muted">
            When on, every group role only gets the rows its rules allow - a role with no rule for an action gets no
            rows for it. This switch is for the whole table, not just this role. The app itself is not affected.
          </span>
        </span>
      </label>

      <div className="rounded-lg border border-admin-border">
        {draft.rowPolicies.length === 0 ? (
          <p className="px-3 py-4 text-center text-sm text-admin-muted">
            No row rules for <span className="font-mono">{draft.role}</span> yet.
          </p>
        ) : (
          <ul>
            {draft.rowPolicies.map((policy, index) => (
              <li
                key={policy.id ?? `new-${index}`}
                className="flex items-start justify-between gap-2 border-b border-admin-border px-3 py-2 text-sm last:border-b-0"
              >
                <div className="flex min-w-0 flex-col gap-1.5">
                  <span className="text-admin-text">
                    Only rows where <span className="font-mono">{policy.column}</span>{" "}
                    {OPERATOR_LABELS[policy.operator]}
                    {policy.operator === "is_current_user" ? (
                      <span className="text-xs text-admin-muted"> (app.user_id)</span>
                    ) : (
                      <span className="font-mono"> {policy.values.join(", ")}</span>
                    )}
                    {!policy.id && <span className="ml-2 text-xs text-admin-muted">(not saved yet)</span>}
                  </span>
                  <CommandCheckboxes
                    idPrefix={`rule-${policy.id ?? index}`}
                    value={policy.commands}
                    onChange={(next) => setRuleCommands(index, next)}
                  />
                  {policy.commands.length === 0 && (
                    <span className="text-xs text-destructive">
                      No action ticked - {policy.id ? "this rule will be removed on save" : "tick one, or remove the rule"}.
                    </span>
                  )}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Remove rule"
                  title="Remove rule"
                  onClick={() => onChange({ ...draft, rowPolicies: draft.rowPolicies.filter((_, i) => i !== index) })}
                >
                  <Trash2 aria-hidden className="size-3.5 text-destructive" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form onSubmit={addRule} className="flex flex-col gap-2 rounded-lg border border-admin-border px-3 py-2">
        <span className="text-xs font-medium text-admin-muted">Add a rule</span>
        <div className="flex flex-wrap items-center gap-2 text-sm text-admin-text">
          Only rows where
          <select value={column} onChange={(event) => setColumn(event.target.value)} className={`${inputClass} font-mono`} aria-label="Column">
            {table.columns.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
          <select value={operator} onChange={(event) => setOperator(event.target.value as PolicyOperator)} className={inputClass} aria-label="Operator">
            {Object.entries(OPERATOR_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          {operator === "is_current_user" ? (
            <span className="min-w-32 flex-1 text-xs text-admin-muted">
              matched against <span className="font-mono">app.user_id</span>, set when a query runs
            </span>
          ) : (
            <input
              type="text"
              value={valuesText}
              onChange={(event) => setValuesText(event.target.value)}
              placeholder={operator === "one_of" ? "value1, value2" : "value"}
              aria-label="Value"
              className={`${inputClass} min-w-32 flex-1 font-mono`}
            />
          )}
          <Button type="submit" size="sm" variant="outline">
            <Plus aria-hidden className="size-3.5" />
            Add
          </Button>
        </div>
        <CommandCheckboxes idPrefix="new-rule" value={commands} onChange={setCommands} />
        {formError && <p className="text-sm text-destructive">{formError}</p>}
      </form>
    </div>
  )
}

// "Applies to: [ ] Read [ ] Update [ ] Delete [ ] Create" - which actions a
// rule limits. Kept in COMMANDS order, so a saved rule compares equal to
// its draft.
function CommandCheckboxes({
  idPrefix,
  value,
  onChange,
}: {
  idPrefix: string
  value: PolicyCommand[]
  onChange: (next: PolicyCommand[]) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-admin-text">
      <span className="text-admin-muted">Applies to:</span>
      {COMMANDS.map((command) => (
        <label key={command} htmlFor={`${idPrefix}-${command}`} className="inline-flex cursor-pointer items-center gap-1.5">
          <input
            id={`${idPrefix}-${command}`}
            type="checkbox"
            checked={value.includes(command)}
            onChange={(event) =>
              onChange(COMMANDS.filter((c) => (c === command ? event.target.checked : value.includes(c))))
            }
          />
          {COMMAND_LABELS[command]}
        </label>
      ))}
    </div>
  )
}

