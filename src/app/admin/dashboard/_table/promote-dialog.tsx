"use client"

import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { GraduationCap } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { callQuery } from "@/lib/query/client"
import { FULL_SCREEN_ON_PHONE } from "@/components/mobile-dialog"
import { escapeConditionLiteral } from "./client-conditions"

// "Promote" on Enrollments: the ticked rows' students get a NEW enrollment
// in the course picked here - e.g. last session's 5 A into next session's 6.
// Their current enrollments stay, so a student keeps one per session.
// Students already in the picked course are skipped, not doubled (the
// table allows a student once per course).

export interface PromoteConfig {
  // Which row columns hold the student's id and name, and the shown extras.
  studentIdColumn: string
  labelColumn: string
  detailColumns?: string[]
}

export interface Course {
  id: string
  className: string
  code: string | null
  session: string | null
}

// The tables involved, and the alias their generated queries use for them
// ("Courses" -> C, "Enrollments" -> E - see orchestration's toAlias).
const COURSES = { name: "courses", alias: "C" }
const ENROLLMENTS = { name: "enrollments", alias: "E" }

// Only the classes this user may add students to (courses.get-enrollable:
// every class for the owner / podlet_admin, a group only its scoped ones) -
// used by Promote and by Enroll (ExistingRowPicker).
export async function fetchClasses(): Promise<Course[]> {
  const { rows } = await callQuery<{ rows: Course[] }>(`${COURSES.name}.get-enrollable`, {
    limit: 200,
    // Newest session first; within one, the order the courses were made in.
    sort: [
      { field: `${COURSES.alias}.session`, direction: "desc" },
      { field: `${COURSES.alias}.id`, direction: "asc" },
    ],
  })
  return rows
}

export function PromoteDialog({
  config,
  rows,
  onDone,
}: {
  config: PromoteConfig
  rows: Record<string, unknown>[]
  onDone: () => void
}) {
  const [open, setOpen] = useState(false)
  const [classId, setClassId] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)

  const { data: classes, error: classesError } = useQuery({
    queryKey: ["promote-classes"],
    queryFn: fetchClasses,
    enabled: open,
  })
  const bySession = useMemo(() => {
    const groups = new Map<string, Course[]>()
    for (const cls of classes ?? []) {
      const key = cls.session ?? "No session"
      groups.set(key, [...(groups.get(key) ?? []), cls])
    }
    return [...groups.entries()]
  }, [classes])

  // One entry per student, even if two of their rows are ticked.
  const students = useMemo(() => {
    const seen = new Map<string, Record<string, unknown>>()
    for (const row of rows) {
      const id = row[config.studentIdColumn]
      if (id != null && !seen.has(String(id))) seen.set(String(id), row)
    }
    return [...seen.entries()].map(([id, row]) => ({ id, row }))
  }, [rows, config.studentIdColumn])

  const target = classes?.find((cls) => cls.id === classId)
  const targetLabel = target ? `${target.className}${target.session ? ` (${target.session})` : ""}` : ""

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setClassId("")
      setError(null)
      setResult(null)
    }
  }

  async function handlePromote() {
    if (!classId || students.length === 0) return
    setSubmitting(true)
    setError(null)
    try {
      // Who's already in the picked class - skipped, so nothing is doubled.
      const ids = students.map((student) => student.id)
      const e = ENROLLMENTS.alias
      const already = await callQuery<{ rows: { studentId: string }[] }>(`${ENROLLMENTS.name}.get`, {
        limit: 200,
        filter: `${e}.courseId = "${escapeConditionLiteral(classId)}" AND (${ids
          .map((id) => `${e}.studentId = "${escapeConditionLiteral(id)}"`)
          .join(" OR ")})`,
      })
      const enrolled = new Set(already.rows.map((row) => String(row.studentId)))
      const toEnroll = ids.filter((id) => !enrolled.has(id))

      if (toEnroll.length > 0) {
        await callQuery(`${ENROLLMENTS.name}.bulk-create`, {
          // The enrollment's session is the class's session.
          rows: toEnroll.map((studentId) => ({ studentId, courseId: classId, session: target?.session ?? "" })),
        })
      }
      setResult(
        `Enrolled ${toEnroll.length} student${toEnroll.length === 1 ? "" : "s"} in ${targetLabel}.` +
          (enrolled.size > 0 ? ` ${enrolled.size} ${enrolled.size === 1 ? "was" : "were"} already in it and skipped.` : "")
      )
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button type="button" size="sm" variant="outline" disabled={students.length === 0} />}>
        <GraduationCap aria-hidden className="size-3.5" />
        {`Promote${students.length > 0 ? ` (${students.length})` : ""}`}
      </DialogTrigger>
      <DialogContent className={`flex h-[85vh] flex-col sm:max-w-lg ${FULL_SCREEN_ON_PHONE}`}>
        <DialogHeader className="shrink-0">
          <DialogTitle>
            Promote {students.length} student{students.length === 1 ? "" : "s"}
          </DialogTitle>
          <DialogDescription>
            Each gets a new enrollment in the class you pick. Their current class stays as it is.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4">
          <label className="flex shrink-0 flex-col gap-1">
            <span className="text-xs font-medium text-admin-muted">Promote to</span>
            <select
              value={classId}
              disabled={submitting || Boolean(result)}
              onChange={(event) => setClassId(event.target.value)}
              className="rounded border border-admin-border bg-admin-surface px-2.5 py-1.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"
            >
              <option value="">{classes ? "Pick a class…" : "Loading classes…"}</option>
              {bySession.map(([session, list]) => (
                <optgroup key={session} label={session}>
                  {list.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.className}
                      {cls.code ? ` - ${cls.code}` : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {classesError && (
              <span className="text-xs text-destructive">
                {classesError instanceof Error ? classesError.message : "Couldn't load the classes."}
              </span>
            )}
          </label>

          <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-admin-border">
            {/* Phones: one card per student; the table from "sm" up. */}
            <ul className="divide-y divide-admin-border sm:hidden">
              {students.map(({ id, row }) => (
                <li key={id} className="px-3 py-2">
                  <p className="font-medium text-admin-text">{String(row[config.labelColumn] ?? id)}</p>
                  {(config.detailColumns ?? []).length > 0 && (
                    <p className="text-xs text-admin-muted">
                      {(config.detailColumns ?? [])
                        .map((column) => (row[column] == null ? null : String(row[column])))
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </li>
              ))}
            </ul>
            <table className="hidden w-full text-left text-sm sm:table">
              <thead className="sticky top-0 bg-admin-surface-soft text-xs text-admin-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Student</th>
                  {(config.detailColumns ?? []).map((column) => (
                    <th key={column} className="px-3 py-2 font-medium">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {students.map(({ id, row }) => (
                  <tr key={id} className="border-t border-admin-border">
                    <td className="px-3 py-1.5 text-admin-text">{String(row[config.labelColumn] ?? id)}</td>
                    {(config.detailColumns ?? []).map((column) => (
                      <td key={column} className="px-3 py-1.5 text-admin-muted">
                        {row[column] == null ? "-" : String(row[column])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {result && (
            <p className="shrink-0 rounded-lg border border-admin-border bg-admin-primary-soft px-3 py-2 text-sm text-admin-text">
              {result}
            </p>
          )}
          {error && <p className="shrink-0 text-sm text-destructive">{error}</p>}
        </div>

        <DialogFooter className="shrink-0">
          {result ? (
            <Button type="button" onClick={() => setOpen(false)}>
              Close
            </Button>
          ) : (
            <>
              <Button variant="outline" type="button" disabled={submitting} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="button" disabled={!classId || submitting} onClick={handlePromote}>
                {submitting ? "Promoting…" : targetLabel ? `Promote to ${targetLabel}` : "Promote"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
