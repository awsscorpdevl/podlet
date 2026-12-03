import { QueryProvider } from "@/app/admin/dashboard/table/[backendId]/query-provider"
import { ScopesManager } from "./scopes-manager"

// Team -> Scopes: which rows of a root table each user gets while acting as
// a role (see /api/rbac/scopes). Roles and their permissions / row policies
// are created by the admin in orchestration's Access page, not here.
// Owner only - the API refuses anyone else.
export default function Page() {
  return (
    <QueryProvider>
      <ScopesManager />
    </QueryProvider>
  )
}
