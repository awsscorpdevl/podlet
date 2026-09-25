import { NextRequest, NextResponse } from "next/server"
import { fakeDb } from "@/app/api/data/fake-db"
import { CompilerV2, type ChunkV2 } from "@/lib/compiler/compiler"

// Never trust a client's own validation alone - anything that mutates
// fakeDb.chunks re-validates here first regardless of what the caller
// already checked.

const compiler = new CompilerV2()

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== "object") {
    return NextResponse.json({ saved: false, error: "Request body must be a JSON object" }, { status: 400 })
  }

  const chunk = body as ChunkV2
  if (!chunk.id) {
    return NextResponse.json({ saved: false, error: "chunk.id is required to save" }, { status: 400 })
  }

  const result = compiler.validate(chunk)
  if (!result.valid) {
    return NextResponse.json({ saved: false, error: result.error }, { status: 400 })
  }

  const index = fakeDb.chunks.findIndex((c) => c.id === chunk.id)
  if (index >= 0) {
    fakeDb.chunks[index] = chunk
  } else {
    fakeDb.chunks.push(chunk)
  }

  return NextResponse.json({ saved: true })
}
