"use client"

import { useQuery } from "@tanstack/react-query"
import { callQuery } from "@/lib/query/client"
import { escapeConditionLiteral } from "./client-conditions"
import { fetchChunkMetadata } from "./chunk-metadata"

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

export function ForeignKeyLabel({ backendId, field, value }: { backendId: string; field: string; value: string }) {
  const { data: metadata } = useQuery({
    queryKey: ["chunk-meta", backendId],
    queryFn: () => fetchChunkMetadata(backendId),
  })
  const alias = metadata?.alias
  const { data: row } = useQuery({
    queryKey: ["fk-label", backendId, field, value],
    enabled: Boolean(alias && value),
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const result = await callQuery<{ rows: Record<string, unknown>[] }>(`${backendId}.get`, {
        filter: `${alias}.${field} = "${escapeConditionLiteral(value)}"`,
        limit: 1,
      })
      return result.rows[0] ?? null
    },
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
