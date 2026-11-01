import { QueryProvider } from "../../../table/[backendId]/query-provider"
import { BulkUploadPage } from "./bulk-upload-page"

// TEMPORARY standalone page: the Excel bulk upload for any one bulk request
// of any chunk, by URL - e.g. /admin/dashboard/bulk-upload/students/create-with-class
// (new students, each placed in a class). The same BulkUploadPanel the
// table's own "Bulk create" dialog uses; this only gives a hand-authored
// bulk query (which no table button knows about yet) somewhere to live.
export default async function Page({ params }: { params: Promise<{ backendId: string; requestName: string }> }) {
  const { backendId, requestName } = await params
  return (
    <QueryProvider>
      <BulkUploadPage backendId={backendId} requestName={requestName} />
    </QueryProvider>
  )
}
