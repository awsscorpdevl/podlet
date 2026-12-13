"use client"

import { useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { BookOpenIcon, Loader2Icon, PlusIcon, SearchIcon, UsersIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { AssignSubjectsDialog } from "./assign-subjects-dialog"
import { type CourseSubject, fetchLinks, fetchSubjectTeachers } from "./data"
import { SubjectDialog } from "./subject-dialog"

// Course subjects as a board: one card per course, its subjects as chips
// (filled = required, dashed = optional). Everything on it comes from one
// joined query, course-subjects.get-with-details - each row carries the
// course's name, code and session and the subject's name - so a user sees
// exactly the links their role's row rules allow, and the courses those
// links belong to (a class teacher: their own classes). A course with no
// subjects yet has no rows, so no card; "Assign subjects" is where it gets
// its first ones.
//
// canCreate / canDelete: whether this user may add / remove links; the
// buttons are only shown when they may.
//
// A chip is one tap target (no small buttons side by side to miss-tap): it
// opens SubjectDialog - the owner's subject teachers for it (the count shows
// on the chip), and "Remove from <course>" with a second confirming tap.

interface CourseCard {
  courseId: string
  className: string
  courseCode: string | null
  session: string | null
  links: CourseSubject[]
}

export function CourseSubjectsBoard({
  session,
  canCreate,
  canDelete,
  isOwner,
}: {
  session: string | null
  canCreate: boolean
  canDelete: boolean
  isOwner: boolean
}) {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState("")
  const [dialog, setDialog] = useState<{ open: boolean; courseIds: string[] }>({ open: false, courseIds: [] })
  // The chip tapped - its SubjectDialog is open.
  const [openLink, setOpenLink] = useState<CourseSubject | null>(null)

  const links = useQuery({ queryKey: ["cs-links", session], queryFn: () => fetchLinks(session) })
  const teachers = useQuery({ queryKey: ["cs-teachers"], queryFn: fetchSubjectTeachers, enabled: isOwner })

  // One card per course, straight from the joined rows. Rows come required
  // first, then by subject name; cards newest session first, then by code.
  const cards = useMemo(() => {
    const byCourse = new Map<string, CourseCard>()
    for (const link of links.data ?? []) {
      const card = byCourse.get(link.courseId) ?? {
        courseId: link.courseId,
        className: link.className ?? link.courseId,
        courseCode: link.courseCode,
        session: link.session,
        links: [],
      }
      card.links.push(link)
      byCourse.set(link.courseId, card)
    }
    return [...byCourse.values()].sort(
      (a, b) =>
        (b.session ?? "").localeCompare(a.session ?? "") ||
        (a.courseCode ?? a.className).localeCompare(b.courseCode ?? b.className, undefined, { numeric: true })
    )
  }, [links.data])

  const term = search.trim().toLowerCase()
  const visible = cards.filter(
    (card) =>
      !term ||
      card.className.toLowerCase().includes(term) ||
      (card.courseCode ?? "").toLowerCase().includes(term) ||
      card.links.some((link) => (link.subjectName ?? "").toLowerCase().includes(term))
  )

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["cs-links"] })
  const chipOpens = isOwner || canDelete

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-admin-muted" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search a course or subject…"
            className="w-full rounded border border-admin-border bg-admin-surface py-1.5 pl-8 pr-2.5 text-sm text-admin-text focus:outline-none focus:ring-2 focus:ring-admin-primary"
          />
        </div>
        <span className="text-sm text-admin-muted">
          {links.data ? `${cards.length} courses · ${links.data.length} subject links` : ""}
        </span>
        {canCreate && (
          <Button size="sm" onClick={() => setDialog({ open: true, courseIds: [] })} disabled={!links.data}>
            <PlusIcon />
            Assign subjects
          </Button>
        )}
      </div>

      <div className="flex items-center gap-4 text-xs text-admin-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-5 rounded-full bg-admin-primary" /> required
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-5 rounded-full border border-dashed border-admin-primary" /> optional
        </span>
      </div>

      {links.error ? (
        <p className="rounded-xl border border-admin-border bg-admin-surface px-4 py-6 text-center text-admin-muted">
          {links.error instanceof Error ? links.error.message : "Couldn't load the course subjects."}
        </p>
      ) : links.isLoading ? (
        <p className="flex items-center justify-center gap-2 py-10 text-sm text-admin-muted">
          <Loader2Icon className="size-4 animate-spin" /> Loading…
        </p>
      ) : visible.length === 0 ? (
        <p className="rounded-xl border border-admin-border bg-admin-surface px-4 py-6 text-center text-admin-muted">
          {term
            ? "Nothing matches your search."
            : canCreate
              ? "No course has subjects in this session yet - use Assign subjects."
              : "No course subjects to show in this session."}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((card) => (
            <div
              key={card.courseId}
              className="flex flex-col gap-3 rounded-xl border border-admin-border bg-admin-surface p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate font-semibold text-admin-text">{card.className}</h3>
                  <p className="truncate text-xs text-admin-muted">
                    {[card.courseCode, !session ? card.session : null].filter(Boolean).join(" · ") || " "}
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-admin-surface-soft px-2 py-0.5 text-xs text-admin-muted">
                  <BookOpenIcon className="size-3" />
                  {card.links.length}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {card.links.map((link) => {
                  const teacherCount = teachers.data?.get(link.id)?.length ?? 0
                  const look = `inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                    link.isOptional
                      ? "border border-dashed border-admin-primary text-admin-primary-strong"
                      : "bg-admin-primary text-white"
                  }`
                  const label = (
                    <>
                      {link.subjectName ?? link.subjectId}
                      {/* The owner always sees it - the hint that tapping assigns teachers. */}
                      {isOwner && (
                        <span
                          className={`inline-flex items-center gap-0.5 ${teacherCount > 0 ? "opacity-90" : "opacity-60"}`}
                        >
                          <UsersIcon className="size-3" />
                          <span className="tabular-nums">{teacherCount > 0 ? teacherCount : "+"}</span>
                        </span>
                      )}
                    </>
                  )
                  return chipOpens ? (
                    <button
                      key={link.id}
                      type="button"
                      title={`${link.isOptional ? "Optional" : "Required"} - tap to ${isOwner ? "assign teachers or remove" : "remove"}`}
                      onClick={() => setOpenLink(link)}
                      className={`${look} hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-admin-primary focus-visible:ring-offset-1`}
                    >
                      {label}
                    </button>
                  ) : (
                    <span key={link.id} title={link.isOptional ? "Optional" : "Required"} className={look}>
                      {label}
                    </span>
                  )
                })}
              </div>

              {canCreate && (
                <button
                  type="button"
                  onClick={() => setDialog({ open: true, courseIds: [card.courseId] })}
                  className="mt-auto inline-flex items-center gap-1 self-start text-xs font-medium text-admin-primary-strong hover:underline"
                >
                  <PlusIcon className="size-3" />
                  Add subjects
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {openLink && (
        <SubjectDialog
          // Starts over once the teachers have loaded, if it was opened before.
          key={`${openLink.id}-${teachers.isSuccess}`}
          link={openLink}
          teachers={teachers.data?.get(openLink.id) ?? []}
          isOwner={isOwner}
          canDelete={canDelete}
          onClose={() => setOpenLink(null)}
          onTeachersChanged={() => void queryClient.invalidateQueries({ queryKey: ["cs-teachers"] })}
          onRemoved={refresh}
        />
      )}

      {dialog.open && links.data && (
        <AssignSubjectsDialog
          session={session}
          links={links.data}
          initialCourseIds={dialog.courseIds}
          onClose={() => setDialog({ open: false, courseIds: [] })}
          onDone={refresh}
        />
      )}
    </div>
  )
}
