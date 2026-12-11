import { cookies } from "next/headers"
import { NextRequest, NextResponse } from "next/server"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"
import { fetchQuery } from "@/lib/query/definitions"
import { queryErrorResponse } from "@/lib/query/errors"
import { runQuery, type Caller } from "@/lib/query/run"
import type { QueryField } from "@/lib/query/types"

// One backend query per URL (orchestration's backend_queries):
//
//   POST /api/q/students.get   { "limit": 20, "sort": [{ "field": "studentName", "direction": "asc" }] }
//     -> the query's response, e.g. { "rows": [...], "total": 445 }
//   GET  /api/q/students.get
//     -> what to send and what comes back: { id, group, description, access, request, response }
//
// The body is the request fields, by name. Who may call it is the query's
// "access"; what a member may read or write is their group role's job in
// the database (see lib/query/run.ts).

async function currentCaller(): Promise<Caller | null> {
  const sessionId = (await cookies()).get(SESSION_COOKIE_NAME)?.value
  if (!sessionId) return null
  const session = await getSession(sessionId).catch((error) => {
    if (error instanceof SessionStoreUnavailableError) return null
    throw error
  })
  return session ? { userId: session.userId, isOwner: session.userAccountType === "owner" } : null
}

type Params = { params: Promise<{ queryId: string }> }

export async function POST(request: NextRequest, { params }: Params) {
  const { queryId } = await params
  let body: unknown = {}
  try {
    const query = await fetchQuery(queryId)
    if (!query) return NextResponse.json({ error: `No query named "${queryId}".` }, { status: 404 })
    body = await request.json().catch(() => ({}))
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "The request body must be a JSON object." }, { status: 400 })
    }
    return NextResponse.json(await runQuery(query, body as Record<string, unknown>, await currentCaller()))
  } catch (error) {
    return queryErrorResponse(error, body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : undefined)
  }
}

// The client-facing part of a field: what a frontend needs to build the request.
function describeField(field: QueryField): Record<string, unknown> {
  return {
    type: field.type,
    ...(field.required ? { required: true } : {}),
    ...(field.default !== undefined ? { default: field.default } : {}),
    ...(field.max !== undefined ? { max: field.max } : {}),
    ...(field.pattern ? { pattern: field.pattern, patternMessage: field.patternMessage } : {}),
    ...(field.table ? { table: field.table } : {}),
    ...(field.itemFields
      ? {
          itemFields: Object.fromEntries(
            Object.entries(field.itemFields)
              .filter(([, item]) => item.source === "client")
              .map(([key, item]) => [key, describeField(item)])
          ),
          maxItems: field.maxItems ?? 500,
        }
      : {}),
  }
}

export async function GET(_request: NextRequest, { params }: Params) {
  const { queryId } = await params
  try {
    if (!(await currentCaller())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    const query = await fetchQuery(queryId)
    if (!query) return NextResponse.json({ error: `No query named "${queryId}".` }, { status: 404 })
    return NextResponse.json({
      id: query.id,
      group: query.group,
      description: query.description,
      access: query.access,
      // Only what the client sends - system fields are filled by podlet.
      request: Object.fromEntries(
        Object.entries(query.request)
          .filter(([, field]) => field.source === "client")
          .map(([key, field]) => [key, describeField(field)])
      ),
      response: query.response,
    })
  } catch (error) {
    return queryErrorResponse(error)
  }
}
