"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import { Loader2Icon } from "lucide-react"
import { isOwner, useSession } from "@/lib/session"
import { fetchChunkMetadata } from "@/app/admin/dashboard/_table/chunk-metadata"
import { EnumTabs } from "@/app/admin/dashboard/_table/enum-tabs"
import { parseFilterParam } from "@/app/admin/dashboard/_table/filter-param"
import { QueryProvider } from "@/app/admin/dashboard/_table/query-provider"
import { CourseSubjectsBoard } from "./course-subjects-board"

// Tables -> Course subjects: which subjects each course teaches (the
// CourseSubjects many-to-many table), as a board of course cards with
// subject chips. A tab per session on top - the same URL filter as the
// Courses page's tabs (FILTER(C.session:[...])), so links between the two
// keep the picked session.
const SESSION_FIELD = "C.session"

export default function Page() {
  return (
    <QueryProvider>
      <Suspense fallback={null}>
        <CourseSubjectsPage />
      </Suspense>
    </QueryProvider>
  )
}

function CourseSubjectsPage() {
  const user = useSession()
  const filter = useSearchParams().get("filter") ?? undefined

  // The session values come from the Courses table's session enum; whether
  // this user may add / remove course subjects from their role's grants (the
  // owner may always) - the board hides what they can't use.
  const setup = useQuery({
    queryKey: ["course-subjects-setup"],
    queryFn: async () => {
      const [courses, links] = await Promise.all([
        fetchChunkMetadata("courses").catch(() => null),
        fetchChunkMetadata("course-subjects").catch(() => null),
      ])
      return {
        sessions: courses?.columns.find((column) => column.column === "session")?.enumValues ?? [],
        canCreate: links?.permissions?.canCreate ?? false,
        canDelete: links?.permissions?.canDelete ?? false,
      }
    },
    staleTime: 60_000,
  })

  const active = parseFilterParam(filter)[SESSION_FIELD] ?? []
  // One tab picked = that session; "All" (or several) = every session.
  const current = active.length === 1 ? active[0] : null

  return (
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto max-w-6xl">
        <h1 className="mb-1 text-xl sm:text-2xl font-bold text-admin-text">Course subjects</h1>
        <p className="mb-4 text-sm text-admin-muted">Which subjects each course teaches.</p>
        {!setup.data ? (
          <div className="flex justify-center py-16" aria-busy>
            <Loader2Icon aria-label="Loading" className="size-6 animate-spin text-admin-muted" />
          </div>
        ) : (
          <>
            {setup.data.sessions.length > 0 && (
              <EnumTabs field={SESSION_FIELD} values={setup.data.sessions} active={active} />
            )}
            {/* Keyed by session so the board starts fresh on a tab change. */}
            <CourseSubjectsBoard
              key={current ?? "all"}
              session={current}
              canCreate={setup.data.canCreate}
              canDelete={setup.data.canDelete}
              isOwner={isOwner(user)}
            />
          </>
        )}
      </div>
    </div>
  )
}
