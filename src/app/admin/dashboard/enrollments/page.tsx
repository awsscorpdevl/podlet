import { ChunkTable } from "../table/[backendId]/page"

// Tables -> Enrollments: every enrollment (a student in a course) with the
// student's and the course's details joined in - enrollments'
// "get-with-details" request - plus search, filters, sort, pages,
// one Create and one Edit for the student and course together, delete,
// a tab per session and "Promote". For a member it
// runs inside their group role, so without read permission on Students /
// Courses the whole request is refused and that's what the page shows.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; limit?: string; page?: string; filter?: string; search?: string }>
}) {
  return (
    <ChunkTable
      backendId="enrollments"
      requestName="get-with-details"
      title="Enrollments"
      hiddenColumns={["createdAt", "updatedAt"]}
      // A tab per session (the course's, from courses' session enum).
      tabs={{ column: "session", valuesFrom: "courses" }}
      // Tick students, then "Promote": a new enrollment in the picked course.
      promote={{ studentIdColumn: "studentId", labelColumn: "studentName", detailColumns: ["fatherName", "className", "session"] }}
      // Who, then which course, then the rest. The enrollment's own ids (id,
      // studentId, courseId) are hidden like every id.
      columnOrder={[
        "studentName",
        "fatherName",
        "motherName",
        "className",
        "classCode",
        "session",
        "courseFee",
        "discountOnFee",
        "courseFeeAfterDiscount",
        "admissionFee",
        "discountOnAdmissionFee",
        "admissionFeeAfterDiscount",
        "gender",
        "caste",
        "dateOfBirth",
        "scholarNumber",
        "SSSMID",
        "adhaarCardId",
        "mobileNumber",
      ]}
      // One Create and one Edit for the student and their course together
      // (joined queries), not a separate form per table.
      combined={{
        alsoFrom: ["students"],
        createQueryId: "enrollments.create-with-details",
        updateQueryId: "enrollments.update-with-details",
        createTitle: "New student enrollment",
        updateTitle: "Edit student enrollment",
        // The session is always the class's - filled in, not typed.
        copied: [{ field: "session", from: "courseId", column: "session" }],
        // Only the owner gives a discount; teachers just see it on the card.
        ownerOnly: ["discountOnFee", "discountOnAdmissionFee"],
        // Changed with "Fee" (its own query), never in the general Edit.
        updateHidden: ["discountOnFee", "discountOnAdmissionFee"],
        // Create: pick the class first, then every student is listed
        // (search, scrolls for more) with the ones already in that class
        // marked; tapping any other adds them to it. "New student" opens
        // the full student + class form above, class filled in.
        pickExisting: {
          queryId: "students.get-for-course",
          alias: "S",
          field: "studentId",
          parentField: "courseId",
          fromParent: { session: "session" },
          flagColumn: "inCourse",
          labelColumn: "studentName",
          detailColumns: [
            ["fatherName", "Father"],
            ["motherName", "Mother"],
            ["adhaarCardId", "Aadhaar"],
            ["scholarNumber", "Scholar no."],
          ],
          title: "Enroll students",
          parentLabel: "Class",
          searchPlaceholder: "Search name, father, mother, Aadhaar, scholar no…",
          newLabel: "New student",
          flaggedLabel: "Already in class",
          addedMessage: "Enrolled {name} in {parent}.",
        },
      }}
      // "Fee" on each card (owner only): the two discounts, each 0 up to its
      // class's fee - enrollments.update-fee refuses anything else too.
      feeUpdate={{
        queryId: "enrollments.update-fee",
        fields: [
          { field: "discountOnFee", feeColumn: "courseFee", label: "Course fee" },
          { field: "discountOnAdmissionFee", feeColumn: "admissionFee", label: "Admission fee" },
        ],
      }}
      // Tick students, then "Print document": an ID card, fee receipt… designed
      // on this list in Documents (owner only).
      printDocuments
      searchParams={await searchParams}
    />
  )
}
