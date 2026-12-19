"use client"

import { callQuery } from "@/lib/query/client"
import { buildClientConditions, escapeConditionLiteral } from "@/app/admin/dashboard/_table/client-conditions"
import { toTemplate, type DocElement, type DocSource, type DocTemplate } from "./document-model"

// The few reads/writes the document pages make - all through the generated
// document-templates.* / document-prints.* queries and the sources' own "get".

interface ListReply {
  rows: Record<string, unknown>[]
  total?: number
  hiddenColumns?: string[]
}

// A write's reply row may come back keyed "DT.id" or "id".
const pick = (row: Record<string, unknown> | undefined, column: string) =>
  row ? (row[column] ?? row[`DT.${column}`] ?? row[`DP.${column}`]) : undefined

export async function fetchTemplates(): Promise<DocTemplate[]> {
  const reply = await callQuery<ListReply>("document-templates.get", { limit: 200, sort: "DT.id:desc" })
  return reply.rows.map(toTemplate)
}

export async function fetchTemplate(id: string): Promise<DocTemplate | null> {
  const reply = await callQuery<ListReply>("document-templates.get", {
    filter: `DT.id = "${escapeConditionLiteral(id)}"`,
    limit: 1,
  })
  return reply.rows[0] ? toTemplate(reply.rows[0]) : null
}

export async function createTemplate(input: {
  name: string
  kind: string
  sourceQueryId: string
  widthMm: number
  heightMm: number
  sheet: string
  createdBy: string
}): Promise<string> {
  const reply = await callQuery<{ created?: Record<string, unknown>[] }>("document-templates.create", {
    ...input,
    widthMm: String(input.widthMm),
    heightMm: String(input.heightMm),
    backgroundUrl: "",
    layout: "[]",
    isActive: "true",
  })
  return String(pick(reply.created?.[0], "id") ?? "")
}

export async function saveTemplate(template: DocTemplate, layout: DocElement[]): Promise<void> {
  await callQuery("document-templates.update", {
    id: template.id,
    name: template.name,
    kind: template.kind,
    sheet: template.sheet,
    widthMm: String(template.widthMm),
    heightMm: String(template.heightMm),
    backgroundUrl: template.backgroundUrl,
    isActive: String(template.isActive),
    layout: JSON.stringify(layout),
  })
}

export async function setTemplateActive(id: string, isActive: boolean): Promise<void> {
  await callQuery("document-templates.update", { id, isActive: String(isActive) })
}

/** The columns a source's rows carry (from one row), less any the caller can't read. */
export async function fetchSourceSample(source: DocSource): Promise<{ columns: string[]; row: Record<string, unknown> | null }> {
  const reply = await callQuery<ListReply>(source.queryId, { limit: 1 })
  const row = reply.rows[0] ?? null
  const hidden = new Set(reply.hiddenColumns ?? [])
  return { columns: row ? Object.keys(row).filter((column) => !hidden.has(column)) : [], row }
}

export const ROWS_PAGE = 50

export async function fetchSourceRows(source: DocSource, search: string, offset: number): Promise<{ rows: Record<string, unknown>[]; total: number }> {
  const filter = buildClientConditions(
    {},
    search.trim(),
    source.searchColumns.map((column) => `${source.alias}.${column}`)
  )
  const reply = await callQuery<ListReply>(source.queryId, {
    ...(filter ? { filter } : {}),
    sort: `${source.alias}.${source.titleColumn}:asc`,
    limit: ROWS_PAGE,
    offset,
  })
  return { rows: reply.rows, total: Number(reply.total ?? reply.rows.length) }
}

export async function logPrint(templateId: string, rowIds: string[], printedBy: string): Promise<void> {
  await callQuery("document-prints.create", {
    templateId,
    rowIds: JSON.stringify(rowIds),
    printedBy,
    printedAt: new Date().toISOString(),
  })
}

/** The uploaded images a document uses: its background and any fixed logos. */
export function imagesOf(backgroundUrl: string, layout: DocElement[]): Set<string> {
  const urls = new Set<string>()
  if (backgroundUrl) urls.add(backgroundUrl)
  for (const element of layout) if (element.type === "image" && !element.column && element.url) urls.add(element.url)
  return urls
}

/** Asks the server to delete images a save just stopped using (it re-checks every one). */
export async function cleanupImages(urls: string[]): Promise<void> {
  if (urls.length === 0) return
  await fetch("/api/documents/cleanup-images", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ urls }),
  })
}
