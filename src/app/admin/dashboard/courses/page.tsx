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
      // The owner also sees each course's class teachers (classteacher
      // scopes on Courses) and changes them from a searchable user dropdown.
      ownerRequestName="get-with-teachers"
      assignees={{
        column: "classTeachers",
        idColumn: "id",
        rowIdField: "courseId",
        addQueryId: "courses.add-class-teacher",
        removeQueryId: "courses.remove-class-teacher",
        label: "Class teachers",
        titleColumn: "className",
      }}
      // Only there for the search box.
      hiddenColumns={["classTeacherNames"]}
      columnOrder={["className", "code", "session", "courseFee", "admissionFee", "classTeachers"]}
      searchParams={await searchParams}
    />
  )
}
