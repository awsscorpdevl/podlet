import { NextRequest, NextResponse } from "next/server"
import { fakeDb } from "@/app/api/data/fake-db"
import { Compiler, type UniversalQueryChunk } from "@/lib/compiler/compiler"

// Never trust the chunk-editor UI's client-side validation alone - it's
// there for fast feedback as you type, but anything that actually
// mutates fakeDb.chunks re-validates here first regardless of what the
// browser already checked.

const compiler = new Compiler()

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== "object") {
    return NextResponse.json({ saved: false, error: "Request body must be a JSON object" }, { status: 400 })
  }

  const chunk = body as UniversalQueryChunk
  if (!chunk.id) {
    return NextResponse.json({ saved: false, error: "chunk.id is required to save" }, { status: 400 })
  }

  const result = compiler.validate(chunk)
  if (!result.valid) {
    return NextResponse.json({ saved: false, error: result.error }, { status: 400 })
  }

  const index = fakeDb.chunks.findIndex((c) => (c as UniversalQueryChunk).id === chunk.id)
  if (index >= 0) {
    fakeDb.chunks[index] = chunk
  } else {
    fakeDb.chunks.push(chunk)
  }

  return NextResponse.json({ saved: true })
}
