import { QueryProvider } from "@/app/admin/dashboard/table/[backendId]/query-provider"
import { AppUserRolesManager } from "./app-user-roles-manager"

// Team -> App User Roles: which group role each app user acts as, and which
// row of each table is theirs (see /api/rbac/app-user-roles). Owner only -
// the API refuses anyone else.
export default function Page() {
  return (
    <QueryProvider>
      <AppUserRolesManager />
    </QueryProvider>
  )
}
