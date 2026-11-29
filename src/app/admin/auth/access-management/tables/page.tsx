import { QueryProvider } from "../role-assignment/query-provider"
import { TablesOverview } from "./tables-overview"

// Team -> Tables: every database table and its columns (see
// /api/rbac/tables). Owner only - the API refuses anyone else.
export default function Page() {
  return (
    <QueryProvider>
      <TablesOverview />
    </QueryProvider>
  )
}
