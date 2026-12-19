"use client"

import { useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { callQuery } from "@/lib/query/client"
import { escapeConditionLiteral } from "./client-conditions"
import { fetchChunkMetadata, type ChunkColumnMetadata } from "./chunk-metadata"

// What a foreign-key field shows instead of the bare id it holds - e.g. a
// course's "202526KG01 · KG-I" rather than "ADC00002", which means nothing
// to a reader. The referenced row is looked up once through its table's own
// "get" (cached), and labelled with its code-like column and its name-like
// column. Falls back to the id itself while loading or if nothing matches.

const isCodeColumn = (name: string) => /^code$/i.test(name) || /code$/i.test(name)
const isNameColumn = (name: string) => /name$/i.test(name) || /^name/i.test(name)

export function foreignKeyLabel(row: Record<string, unknown> | null | undefined): string | null {
  if (!row) return null
  const keys = Object.keys(row)
  const pick = (test: (name: string) => boolean) => {
    const key = keys.find((name) => test(name) && row[name] != null && String(row[name]).trim() !== "")
    return key ? String(row[key]) : null
  }
  const parts = [pick(isCodeColumn), pick(isNameColumn)].filter(Boolean)
  return parts.length > 0 ? parts.join(" · ") : null
}

// The row a foreign key points at (e.g. the picked course), through its
// table's own "get" - cached under one key, shared by the label below and
// by copied fields (useCopiedValues).
function referencedRowQuery(queryClient: QueryClient, backendId: string, field: string, value: string) {
  return {
    queryKey: ["fk-label", backendId, field, value],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const metadata = await queryClient.fetchQuery({
        queryKey: ["chunk-meta", backendId],
        queryFn: () => fetchChunkMetadata(backendId),
      })
      if (!metadata?.alias) return null
      const result = await callQuery<{ rows: Record<string, unknown>[] }>(`${backendId}.get`, {
        filter: `${metadata.alias}.${field} = "${escapeConditionLiteral(value)}"`,
        limit: 1,
      })
      return result.rows[0] ?? null
    },
  }
}

export function ForeignKeyLabel({ backendId, field, value }: { backendId: string; field: string; value: string }) {
  const queryClient = useQueryClient()
  const { data: row } = useQuery({
    ...referencedRowQuery(queryClient, backendId, field, value),
    enabled: Boolean(value),
  })

  const label = foreignKeyLabel(row)
  if (!label) return <>{value}</>
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="truncate">{label}</span>
      <span className="shrink-0 font-mono text-xs text-admin-muted">{value}</span>
    </span>
  )
}

// A form field filled from the row another field points at, and not typed:
// e.g. an enrollment's "session" is the picked course's "session".
export interface CopiedField {
  // The field it fills, the foreign-key field it follows, and the column of
  // the row that one points at.
  field: string
  from: string
  column: string
}

// Each copied field's value for the form's current values: the referenced
// row's column as text, "" when there's no such row, undefined while it
// loads or before the foreign key is picked.
export function useCopiedValues(
  rules: CopiedField[],
  columns: ChunkColumnMetadata[],
  values: Record<string, string>
): Record<string, string | undefined> {
  const queryClient = useQueryClient()
  const targets = rules.map((rule) => {
    const key = columns.find((column) => column.column === rule.from)
    return {
      rule,
      backendId: key?.backendChunkReference,
      field: key?.backendChunkReferenceField ?? "id",
      value: values[rule.from] ?? "",
    }
  })
  const results = useQueries({
    queries: targets.map((target) => ({
      ...referencedRowQuery(queryClient, target.backendId ?? "", target.field, target.value),
      enabled: Boolean(target.backendId && target.value),
    })),
  })
  return Object.fromEntries(
    targets.map((target, i) => {
      const row = results[i]?.data
      if (!target.value || row === undefined) return [target.rule.field, undefined]
      const cell = row?.[target.rule.column]
      return [target.rule.field, cell == null ? "" : String(cell)]
    })
  )
}
