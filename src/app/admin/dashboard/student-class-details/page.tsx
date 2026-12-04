import { ChunkTable } from "../table/[backendId]/page"

// Tables -> Student class details: the full student-class table (search,
// filters, sort, pages, create/update/delete), listing student-class's
// "get-with-details" request - each link with its student's and academic
// class's details joined in. For a member it runs inside their group role,
// so without read permission on Students / AcademicClasses the whole
// request is refused and that's what the page shows.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; limit?: string; page?: string; filter?: string; search?: string }>
}) {
  return (
    <ChunkTable
      backendId="student-class"
      requestName="get-with-details"
      title="Student class details"
      hiddenColumns={["createdAt", "updatedAt"]}
      // A tab per session (the class's, from academic-classes' session enum).
      tabs={{ column: "session", valuesFrom: "academic-classes" }}
      // Tick students, then "Promote": a new enrollment in the picked class.
      promote={{ studentIdColumn: "studentId", labelColumn: "studentName", detailColumns: ["fatherName", "className", "session"] }}
      // Who, then which class, then the rest. The link's own ids (id,
      // studentId, academicClassId) are hidden like every id.
      columnOrder={[
        "studentName",
        "fatherName",
        "motherName",
        "className",
        "classCode",
        "session",
        "gender",
        "caste",
        "dateOfBirth",
        "scholarNumber",
        "SSSMID",
        "adhaarCardId",
        "mobileNumber",
      ]}
      // Edits the row's student through the students chunk's own "update".
      relatedUpdate={{ backendId: "students", idColumn: "studentId", label: "Edit student" }}
      searchParams={await searchParams}
    />
  )
}
