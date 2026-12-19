"use client"

import { useState } from "react"
import { Loader2Icon, Trash2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { AssigneesPanel, type Assignee } from "@/app/admin/dashboard/_table/assignees-cell"
import { type CourseSubject, deleteLinks } from "./data"

// What tapping a subject chip on the board opens: that subject in that
// course. The owner manages its subject teachers at the top (subject_teacher
// scopes on CourseSubjects, saved at once); removing the subject from the
// course is at the bottom, away from everything else, and needs a second
// tap on "Yes, remove" - so it can't happen by a missed tap. Not while it
// still has subject teachers.

const SUBJECT_TEACHERS = {
  rowIdField: "courseSubjectId",
  addQueryId: "course-subjects.add-subject-teacher",
  removeQueryId: "course-subjects.remove-subject-teacher",
}

export function SubjectDialog({
  link,
  teachers,
  isOwner,
  canDelete,
  onClose,
  onTeachersChanged,
  onRemoved,
}: {
  link: CourseSubject
  teachers: Assignee[]
  isOwner: boolean
  canDelete: boolean
  onClose: () => void
  onTeachersChanged: () => void
  onRemoved: () => Promise<unknown>
}) {
  const [confirming, setConfirming] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const subject = link.subjectName ?? link.subjectId
  const course = link.className ?? link.courseId
  // A subject with teachers isn't removed: their access would point at a
  // subject that's gone. (Only the owner sees teachers, so only they're held back.)
  const hasTeachers = isOwner && teachers.length > 0

  async function remove() {
    setRemoving(true)
    setError(null)
    try {
      await deleteLinks([link.id])
      await onRemoved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove it")
      setRemoving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-md">
        <DialogHeader className="shrink-0">
          <DialogTitle>
            {subject} · {course}
          </DialogTitle>
          <DialogDescription>
            {link.isOptional ? "Optional" : "Required"} subject
            {link.courseCode ? ` · ${link.courseCode}` : ""}
            {link.session ? ` · ${link.session}` : ""}
          </DialogDescription>
        </DialogHeader>

        {isOwner && (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <h3 className="text-sm font-semibold text-admin-text">Subject teachers</h3>
            <p className="text-xs text-admin-muted">
              They see this subject, its class and the class&apos;s students. Saved as soon as you add or remove someone.
            </p>
            <AssigneesPanel rowId={link.id} initial={teachers} config={SUBJECT_TEACHERS} onChanged={onTeachersChanged} />
          </div>
        )}

        {canDelete && (
          <div className="mt-2 flex shrink-0 flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
            {confirming ? (
              <>
                <p className="text-sm text-admin-text">
                  Remove <strong>{subject}</strong> from <strong>{course}</strong>?
                </p>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={removing} onClick={() => setConfirming(false)}>
                    Keep it
                  </Button>
                  <Button type="button" variant="destructive" size="sm" disabled={removing} onClick={remove}>
                    {removing ? <Loader2Icon className="size-3.5 animate-spin" /> : <Trash2Icon className="size-3.5" />}
                    Yes, remove
                  </Button>
                </div>
              </>
            ) : hasTeachers ? (
              <p className="text-sm text-admin-muted">
                To remove {subject} from {course}, take its subject teachers off first.
              </p>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirming(true)}
                className="self-start border-destructive/40 text-destructive hover:bg-destructive/10"
              >
                <Trash2Icon className="size-3.5" />
                Remove from {course}
              </Button>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
        )}

        <DialogFooter className="shrink-0">
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
