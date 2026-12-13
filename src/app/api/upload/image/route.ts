import { randomUUID } from "node:crypto"
import { cookies } from "next/headers"
import { NextRequest, NextResponse } from "next/server"
import { getPool } from "@/lib/db/pool"
import { SESSION_COOKIE_NAME, SessionStoreUnavailableError, getSession } from "@/lib/auth/session"
import { resolveUserRole } from "@/lib/rbac/as-group-role"
import { tableColumns } from "@/lib/query/columns"
import { StorageNotConfiguredError, putPublicObject } from "@/lib/storage/s3"

// POST /api/upload/image  (multipart: file, table, column)
//   -> { url }  - the image's public link, for the form to put in that column
//
// e.g. a student's profilePic: the photo goes to the S3 bucket as
// podlet/Students/profilePic/<random>.jpg and the link comes back. Saving the
// row is still the form's own create / update, so the database's own rules
// decide whether the link is actually kept.
//
// Only someone who may set that column uploads: the owner, or a member whose
// role (their picked one, see session.activeRole) may INSERT or UPDATE it.

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }
const MAX_BYTES = 5 * 1024 * 1024

export async function POST(request: NextRequest) {
  try {
    const sessionId = (await cookies()).get(SESSION_COOKIE_NAME)?.value
    const session = sessionId ? await getSession(sessionId) : null
    if (!session) return NextResponse.json({ error: "Sign in to upload." }, { status: 401 })

    const form = await request.formData()
    const file = form.get("file")
    const table = String(form.get("table") ?? "")
    const column = String(form.get("column") ?? "")
    if (!(file instanceof File)) return NextResponse.json({ error: "No image was sent." }, { status: 400 })
    const ext = TYPES[file.type]
    if (!ext) return NextResponse.json({ error: "Use a JPG, PNG or WebP image." }, { status: 400 })
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "The image is over 5 MB - pick a smaller one." }, { status: 400 })
    if (!(await tableColumns(table)).includes(column)) {
      return NextResponse.json({ error: `${table} has no column "${column}".` }, { status: 400 })
    }

    if (session.userAccountType !== "owner") {
      const role = (await resolveUserRole(session.userId, table, session.activeRole ?? null))?.roleName
      const allowed = role
        ? (
            await getPool().query<{ ok: boolean }>(
              `SELECT has_column_privilege($1, to_regclass(format('public.%I', $2::text)), $3, 'INSERT')
                   OR has_column_privilege($1, to_regclass(format('public.%I', $2::text)), $3, 'UPDATE') AS ok`,
              [role, table, column]
            )
          ).rows[0]?.ok
        : false
      if (!allowed) {
        return NextResponse.json({ error: `Your role may not set ${column} on ${table}.` }, { status: 403 })
      }
    }

    const key = `podlet/${table}/${column}/${randomUUID()}.${ext}`
    const url = await putPublicObject(key, new Uint8Array(await file.arrayBuffer()), file.type)
    return NextResponse.json({ url })
  } catch (error) {
    if (error instanceof SessionStoreUnavailableError || error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    console.error("[upload/image]", error)
    return NextResponse.json({ error: "Upload failed - try again." }, { status: 502 })
  }
}
