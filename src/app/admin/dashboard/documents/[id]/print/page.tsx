import { QueryProvider } from "../../../table/[backendId]/query-provider"
import { OWNER_ONLY_MESSAGE, documentSession } from "../../owner-session"
import { DocumentPrinter } from "./printer"

// Documents -> print one document for picked rows.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { userId, isOwner } = await documentSession()
  return (
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto max-w-6xl">
        {isOwner ? (
          <QueryProvider>
            <DocumentPrinter id={id} userId={userId} />
          </QueryProvider>
        ) : (
          <p className="text-admin-muted">{OWNER_ONLY_MESSAGE}</p>
        )}
      </div>
    </div>
  )
}
