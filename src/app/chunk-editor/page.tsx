"use client"

import { useMemo, useRef, useState } from "react"
import { CheckCircle2Icon, Loader2Icon, XCircleIcon } from "lucide-react"
import { Compiler, type UniversalQueryChunk } from "@/lib/compiler/compiler"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"

const compiler = new Compiler()

const PLACEHOLDER = `{
  "id": "example.getSomething",
  "op": "select",
  "from": "TableName",
  "where": {
    "op": "equal",
    "left": "$id",
    "right": "$input.someId"
  }
}`

type Validity =
  | { state: "empty" }
  | { state: "invalidJson"; error: string }
  | { state: "invalidChunk"; error: string }
  | { state: "valid" }

function checkValidity(raw: string): Validity {
  if (raw.trim() === "") {
    return { state: "empty" }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    return { state: "invalidJson", error: err instanceof Error ? err.message : "Invalid JSON" }
  }

  // Tokenizing + parsing alone (no CodeGeneration, no database) is
  // enough to catch every keyword/syntax mistake - runs entirely in the
  // browser, no network round-trip needed just to check a chunk.
  const result = compiler.validate(parsed as UniversalQueryChunk)
  if (!result.valid) {
    return { state: "invalidChunk", error: result.error }
  }
  return { state: "valid" }
}

export default function ChunkEditorPage() {
  const [raw, setRaw] = useState("")
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const validity = useMemo(() => checkValidity(raw), [raw])

  // Enter keeps the current line's indentation and adds one more
  // 2-space level after an opening brace/bracket, like a code editor -
  // plain textareas otherwise just go back to column 0.
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter") return
    e.preventDefault()

    const el = e.currentTarget
    const start = el.selectionStart
    const end = el.selectionEnd

    const lineStart = raw.lastIndexOf("\n", start - 1) + 1
    const currentLine = raw.slice(lineStart, start)
    const indent = currentLine.match(/^\s*/)?.[0] ?? ""
    const opensBlock = /[{[]\s*$/.test(currentLine)
    const insert = "\n" + indent + (opensBlock ? "  " : "")

    const next = raw.slice(0, start) + insert + raw.slice(end)
    setRaw(next)
    setSaveMessage(null)

    const cursor = start + insert.length
    requestAnimationFrame(() => {
      el.selectionStart = el.selectionEnd = cursor
    })
  }

  const onFormat = () => {
    try {
      setRaw(JSON.stringify(JSON.parse(raw), null, 2))
    } catch {
      // Not valid JSON yet - nothing to format, leave the text as-is.
    }
  }

  const onSave = async () => {
    setSaving(true)
    setSaveMessage(null)
    try {
      const res = await fetch("/api/dynamic-api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: raw,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.saved) {
        setSaveMessage({ ok: false, text: data?.error ?? "Failed to save" })
        return
      }
      setSaveMessage({ ok: true, text: `Saved. Try it at /api/dynamic-api/${JSON.parse(raw).id}` })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
      <Card>
        <CardHeader>
          <CardTitle>Chunk Editor</CardTitle>
          <CardDescription>
            Write a backend chunk as JSON. Validated live in your browser (Tokenizer + Parser, no
            server round-trip) - saving re-validates on the server before it's added to
            fakeDb.chunks.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea
            ref={textareaRef}
            value={raw}
            onChange={(e) => {
              setRaw(e.target.value)
              setSaveMessage(null)
            }}
            onKeyDown={onKeyDown}
            placeholder={PLACEHOLDER}
            className="min-h-96 font-mono text-sm"
            spellCheck={false}
          />

          {validity.state === "invalidJson" && (
            <div className="flex items-start gap-2 text-sm">
              <XCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
              <span className="text-destructive">Invalid JSON: {validity.error}</span>
            </div>
          )}
          {validity.state === "invalidChunk" && (
            <div className="flex items-start gap-2 text-sm">
              <XCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
              <span className="text-destructive">{validity.error}</span>
            </div>
          )}
          {validity.state === "valid" && (
            <div className="flex items-center gap-2 text-sm">
              <CheckCircle2Icon className="size-4 text-emerald-600" />
              <span className="text-emerald-600">Valid chunk</span>
            </div>
          )}

          <div className="flex gap-2">
            <Button variant="outline" onClick={onFormat} disabled={validity.state === "invalidJson"}>
              Format JSON
            </Button>
            <Button onClick={onSave} disabled={validity.state !== "valid" || saving}>
              {saving ? <Loader2Icon className="size-4 animate-spin" /> : null}
              Save chunk
            </Button>
          </div>

          {saveMessage && (
            <p className={saveMessage.ok ? "text-sm text-emerald-600" : "text-sm text-destructive"}>
              {saveMessage.text}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
