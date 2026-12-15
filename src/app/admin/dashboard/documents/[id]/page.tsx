import { QueryProvider } from "../../table/[backendId]/query-provider"
import { OWNER_ONLY_MESSAGE, documentSession } from "../owner-session"
import { DocumentDesigner } from "./designer"

// Documents -> one document's designer.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { isOwner } = await documentSession()
  return (
    <div className="min-h-svh bg-admin-bg p-4 sm:p-6">
      <div className="mx-auto max-w-7xl">
        {isOwner ? (
          <QueryProvider>
            <DocumentDesigner id={id} />
          </QueryProvider>
        ) : (
          <p className="text-admin-muted">{OWNER_ONLY_MESSAGE}</p>
        )}
      </div>
    </div>
  )
}
