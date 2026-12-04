import { ChunkTable } from "../table/[backendId]/page"

// Tables -> Academic Classes: the academic-classes table (search, filters,
// sort, pages, create/update/delete) with a tab per session above it -
// "All", then one per value of the session enum, each showing only that
// session's classes.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; limit?: string; page?: string; filter?: string; search?: string }>
}) {
  return (
    <ChunkTable
      backendId="academic-classes"
      requestName="get"
      title="Academic Classes"
      tabs={{ column: "session" }}
      searchParams={await searchParams}
    />
  )
}
