import { callQuery } from "@/lib/query/client"
import { escapeConditionLiteral } from "@/app/admin/dashboard/_table/client-conditions"
import type { Assignee } from "@/app/admin/dashboard/_table/assignees-cell"

// Courses, subjects and the links between them (CourseSubjects - a
// many-to-many table), read and written through their generated backend
// queries. Aliases are the ones those queries use (orchestration's toAlias).

export interface Course {
  id: string
  className: string
  code: string | null
  session: string | null
}

export interface Subject {
  id: string
  name: string
}

// One link as course-subjects.get-with-details returns it: the join fills
// in the subject's name and the course's name, code and session.
export interface CourseSubject {
  id: string
  courseId: string
  subjectId: string
  isOptional: boolean
  subjectName: string | null
  className: string | null
  courseCode: string | null
  session: string | null
}

// The generated "get" queries return at most this many rows per call.
const PAGE = 200

// Every row of a list query, a page at a time.
async function all<T>(queryId: string, body: Record<string, unknown>): Promise<T[]> {
  const rows: T[] = []
  for (let offset = 0; ; offset += PAGE) {
    const page = await callQuery<{ rows: T[]; total: number }>(queryId, {
      ...body,
      limit: PAGE,
      offset,
    })
    rows.push(...page.rows)
    if (page.rows.length < PAGE || rows.length >= page.total) return rows
  }
}

/** Courses of one session (or all), newest session first, then as made. */
export function fetchCourses(session: string | null): Promise<Course[]> {
  return all<Course>("courses.get", {
    ...(session ? { filter: `C.session = "${escapeConditionLiteral(session)}"` } : {}),
    sort: [
      { field: "C.session", direction: "desc" },
      { field: "C.id", direction: "asc" },
    ],
  })
}

export function fetchSubjects(): Promise<Subject[]> {
  return all<Subject>("subjects.get", {
    sort: [{ field: "S.name", direction: "asc" }],
  })
}

/**
 * Every link of one session (or all), names joined in by the database -
 * course-subjects.get-with-details. Required before optional, then by name.
 */
export async function fetchLinks(session: string | null): Promise<CourseSubject[]> {
  const rows = await all<CourseSubject & { isOptional: boolean | string }>("course-subjects.get-with-details", {
    ...(session ? { filter: `D.session = "${escapeConditionLiteral(session)}"` } : {}),
    sort: [
      { field: "D.isOptional", direction: "asc" },
      { field: "D.subjectName", direction: "asc" },
    ],
  })
  return rows.map((row) => ({
    ...row,
    isOptional: (row.isOptional as unknown) === true || (row.isOptional as unknown) === "true",
  }))
}

/** New links in one request (the table allows a course+subject pair once). */
export async function createLinks(rows: { courseId: string; subjectId: string; isOptional: boolean }[]) {
  if (rows.length === 0) return
  await callQuery("course-subjects.bulk-create", {
    rows: rows.map((row) => ({ ...row, isOptional: String(row.isOptional) })),
  })
}

export async function deleteLinks(ids: string[]) {
  if (ids.length === 0) return
  await callQuery("course-subjects.delete", { id: ids })
}

/**
 * Owner only: each course subject's subject teachers (subject_teacher scopes
 * on CourseSubjects), by course subject id.
 */
export async function fetchSubjectTeachers(): Promise<Map<string, Assignee[]>> {
  const result = await callQuery<{ rows: (Assignee & { courseSubjectId: string })[] }>("course-subjects.get-teachers", {})
  const byLink = new Map<string, Assignee[]>()
  for (const { courseSubjectId, ...teacher } of result.rows) {
    byLink.set(courseSubjectId, [...(byLink.get(courseSubjectId) ?? []), teacher])
  }
  return byLink
}
