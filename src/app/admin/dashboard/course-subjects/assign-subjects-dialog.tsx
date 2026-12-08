"use client"

import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Loader2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { FULL_SCREEN_ON_PHONE } from "@/components/mobile-dialog"
import { type CourseSubject, createLinks, fetchCourses, fetchSubjects } from "./data"

// Links many courses to many subjects in one go: tick courses (left) and
// subjects (right), mark any subject optional, and every new pair is
// created with one bulk request. Pairs that already exist are skipped (the
// table allows each course+subject once).
//
// The choices are loaded when it opens: every course of the session (so a
// course with no subjects yet can get its first ones - it isn't on the
// board, which only shows courses that have links) and every subject.
export function AssignSubjectsDialog({
  session,
  links,
  initialCourseIds,
  onClose,
  onDone,
}: {
  session: string | null
  links: CourseSubject[]
  initialCourseIds: string[]
  onClose: () => void
  onDone: () => Promise<unknown> | void
}) {
  const coursesQuery = useQuery({ queryKey: ["cs-dialog-courses", session], queryFn: () => fetchCourses(session) })
  const subjectsQuery = useQuery({ queryKey: ["cs-dialog-subjects"], queryFn: fetchSubjects })
  const courses = useMemo(() => coursesQuery.data ?? [], [coursesQuery.data])
  const subjects = useMemo(() => subjectsQuery.data ?? [], [subjectsQuery.data])
  const loadError = coursesQuery.error ?? subjectsQuery.error

  const [courseIds, setCourseIds] = useState<Set<string>>(new Set(initialCourseIds))
  // subjectId -> optional?
  const [picked, setPicked] = useState<Map<string, boolean>>(new Map())
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)

  const existing = useMemo(() => new Set(links.map((link) => `${link.courseId}|${link.subjectId}`)), [links])
  // How many of the ticked courses already have each subject.
  const alreadyIn = (subjectId: string) =>
    [...courseIds].filter((courseId) => existing.has(`${courseId}|${subjectId}`)).length

  const pairs = [...courseIds].flatMap((courseId) =>
    [...picked].map(([subjectId, isOptional]) => ({
      courseId,
      subjectId,
      isOptional,
    }))
  )
  const toCreate = pairs.filter((pair) => !existing.has(`${pair.courseId}|${pair.subjectId}`))
  const skipped = pairs.length - toCreate.length

  function toggleCourse(id: string) {
    setCourseIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSubject(id: string) {
    setPicked((current) => {
      const next = new Map(current)
      if (next.has(id)) next.delete(id)
      else next.set(id, false)
      return next
    })
  }

  function setOptional(id: string, optional: boolean) {
    setPicked((current) => new Map(current).set(id, optional))
  }

  async function submit() {
    setSubmitting(true)
    setError(null)
    try {
      await createLinks(toCreate)
      await onDone()
      setResult(
        `Added ${toCreate.length} subject link${toCreate.length === 1 ? "" : "s"}` +
          (skipped > 0 ? ` (${skipped} already there, skipped).` : ".")
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add them")
    } finally {
      setSubmitting(false)
    }
  }

  const allCourses = courseIds.size === courses.length && courses.length > 0
  const allSubjects = picked.size === subjects.length && subjects.length > 0

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={`flex h-[85vh] flex-col sm:max-w-3xl ${FULL_SCREEN_ON_PHONE}`}>
        <DialogHeader className="shrink-0">
          <DialogTitle>Assign subjects</DialogTitle>
          <DialogDescription>
            Tick the courses and the subjects they teach. Switch on &quot;optional&quot; for an elective.
          </DialogDescription>
        </DialogHeader>

        {loadError ? (
          <p className="min-h-0 flex-1 text-sm text-destructive">
            {loadError instanceof Error ? loadError.message : "Couldn't load the courses and subjects."}
          </p>
        ) : !coursesQuery.data || !subjectsQuery.data ? (
          <p className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-admin-muted">
            <Loader2Icon className="size-4 animate-spin" /> Loading courses and subjects…
          </p>
        ) : (
          <div className="grid min-h-0 flex-1 gap-3 sm:grid-cols-2">
            <Column
              title={`Courses (${courseIds.size}/${courses.length})`}
              allSelected={allCourses}
              onToggleAll={() => setCourseIds(allCourses ? new Set() : new Set(courses.map((course) => course.id)))}
            >
              {courses.map((course) => (
                <label
                  key={course.id}
                  className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-admin-surface-soft"
                >
                  <input
                    type="checkbox"
                    checked={courseIds.has(course.id)}
                    disabled={submitting || Boolean(result)}
                    onChange={() => toggleCourse(course.id)}
                  />
                  <span className="min-w-0 flex-1 truncate text-admin-text">{course.className}</span>
                  <span className="shrink-0 text-xs text-admin-muted">{course.code ?? course.session}</span>
                </label>
              ))}
            </Column>

            <Column
              title={`Subjects (${picked.size}/${subjects.length})`}
              allSelected={allSubjects}
              onToggleAll={() =>
                setPicked(
                  allSubjects
                    ? new Map()
                    : new Map(subjects.map((subject) => [subject.id, picked.get(subject.id) ?? false]))
                )
              }
            >
              {subjects.map((subject) => {
                const on = picked.has(subject.id)
                const have = alreadyIn(subject.id)
                return (
                  <div
                    key={subject.id}
                    className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-admin-surface-soft"
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={submitting || Boolean(result)}
                        onChange={() => toggleSubject(subject.id)}
                      />
                      <span className="truncate text-admin-text">{subject.name}</span>
                      {have > 0 && (
                        <span className="shrink-0 rounded bg-admin-surface-soft px-1.5 text-[11px] text-admin-muted">
                          {courseIds.size === 1 ? "already added" : `in ${have}/${courseIds.size}`}
                        </span>
                      )}
                    </label>
                    {on && (
                      <label className="flex shrink-0 items-center gap-1.5 text-xs text-admin-muted">
                        optional
                        <Switch
                          size="sm"
                          checked={picked.get(subject.id) ?? false}
                          disabled={submitting || Boolean(result)}
                          onCheckedChange={(checked) => setOptional(subject.id, checked)}
                        />
                      </label>
                    )}
                  </div>
                )
              })}
            </Column>
          </div>
        )}

        <div className="shrink-0 text-sm">
          {result ? (
            <p className="rounded-lg border border-admin-border bg-admin-primary-soft px-3 py-2 text-admin-text">
              {result}
            </p>
          ) : (
            <p className="text-admin-muted">
              {pairs.length === 0
                ? "Pick at least one course and one subject."
                : `Adds ${toCreate.length} link${toCreate.length === 1 ? "" : "s"}` +
                  (skipped > 0 ? ` - ${skipped} already there will be skipped.` : ".")}
            </p>
          )}
          {error && <p className="mt-1 text-destructive">{error}</p>}
        </div>

        <DialogFooter className="shrink-0">
          {result ? (
            <Button type="button" onClick={onClose}>
              Close
            </Button>
          ) : (
            <>
              <Button variant="outline" type="button" disabled={submitting} onClick={onClose}>
                Cancel
              </Button>
              <Button type="button" disabled={submitting || toCreate.length === 0} onClick={submit}>
                {submitting && <Loader2Icon className="animate-spin" />}
                {submitting ? "Adding…" : `Add ${toCreate.length || ""} link${toCreate.length === 1 ? "" : "s"}`.trim()}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// One scrollable checklist with a "select all" toggle in its header.
function Column({
  title,
  allSelected,
  onToggleAll,
  children,
}: {
  title: string
  allSelected: boolean
  onToggleAll: () => void
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-0 flex-col rounded-lg border border-admin-border">
      <div className="flex shrink-0 items-center justify-between border-b border-admin-border bg-admin-surface-soft px-3 py-2">
        <span className="text-xs font-medium text-admin-muted">{title}</span>
        <button
          type="button"
          onClick={onToggleAll}
          className="text-xs font-medium text-admin-primary-strong hover:underline"
        >
          {allSelected ? "Clear" : "Select all"}
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">{children}</div>
    </div>
  )
}
