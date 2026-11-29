import { QueryProvider } from "../../../table/[backendId]/query-provider"
import { QueryResultPage } from "./query-result-page"

// TEMPORARY standalone page: runs one "get"-style request of any chunk and
// shows what comes back - e.g. /admin/dashboard/query/student-class/get-with-details
// (student classes joined with their student and academic class). Made for
// checking what a member's group role lets them see: the rows, or the
// error Postgres refused it with.
export default async function Page({ params }: { params: Promise<{ backendId: string; requestName: string }> }) {
  const { backendId, requestName } = await params
  return (
    <QueryProvider>
      <QueryResultPage backendId={backendId} requestName={requestName} />
    </QueryProvider>
  )
}
