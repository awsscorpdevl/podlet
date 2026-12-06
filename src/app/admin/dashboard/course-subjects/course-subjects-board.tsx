"use client"

import { useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { BookOpenIcon, Loader2Icon, PlusIcon, SearchIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { AssignSubjectsDialog } from "./assign-subjects-dialog"
import { type CourseSubject, deleteLinks, fetchLinks } from "./data"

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
// buttons and the chips' x are only shown when they may.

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
}: {
  session: string | null
  canCreate: boolean
  canDelete: boolean
}) {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState("")
  const [dialog, setDialog] = useState<{ open: boolean; courseIds: string[] }>({ open: false, courseIds: [] })
  const [removing, setRemoving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const links = useQuery({ queryKey: ["cs-links", session], queryFn: () => fetchLinks(session) })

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

  async function remove(link: CourseSubject) {
    if (!confirm(`Remove ${link.subjectName ?? "this subject"} from ${link.className ?? "this course"}?`)) return
    setRemoving(link.id)
    setError(null)
    try {
      await deleteLinks([link.id])
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove it")
    } finally {
      setRemoving(null)
    }
  }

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

      {error && <p className="text-sm text-destructive">{error}</p>}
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
                {card.links.map((link) => (
                  <span
                    key={link.id}
                    title={link.isOptional ? "Optional" : "Required"}
                    className={`inline-flex items-center gap-1 rounded-full py-0.5 text-xs font-medium ${
                      canDelete ? "pl-2.5 pr-1" : "px-2.5"
                    } ${
                      link.isOptional
                        ? "border border-dashed border-admin-primary text-admin-primary-strong"
                        : "bg-admin-primary text-white"
                    }`}
                  >
                    {link.subjectName ?? link.subjectId}
                    {canDelete && (
                      <button
                        type="button"
                        aria-label={`Remove ${link.subjectName ?? "subject"}`}
                        disabled={removing === link.id}
                        onClick={() => remove(link)}
                        className="rounded-full p-0.5 opacity-70 hover:bg-black/10 hover:opacity-100 disabled:opacity-40"
                      >
                        {removing === link.id ? (
                          <Loader2Icon className="size-3 animate-spin" />
                        ) : (
                          <XIcon className="size-3" />
                        )}
                      </button>
                    )}
                  </span>
                ))}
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
