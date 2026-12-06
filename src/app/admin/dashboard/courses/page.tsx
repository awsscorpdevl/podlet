import { ChunkTable } from "../table/[backendId]/page"

// Tables -> Courses: the courses table (search, filters, sort, pages,
// create/update/delete) with a tab per session above it - "All", then one
// per value of the session enum, each showing only that session's courses.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; limit?: string; page?: string; filter?: string; search?: string }>
}) {
  return (
    <ChunkTable
      backendId="courses"
      requestName="get"
      title="Courses"
      tabs={{ column: "session" }}
      searchParams={await searchParams}
    />
  )
}
