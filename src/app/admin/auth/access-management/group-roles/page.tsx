import { QueryProvider } from "@/app/admin/dashboard/table/[backendId]/query-provider"
import { GroupRolesManager } from "./group-roles-manager"

// Team -> Group Roles: create and list the Postgres group roles this app
// made (see /api/rbac/group-roles). Owner only - the API refuses anyone
// else, and the Team menu is only shown to the owner.
export default function Page() {
  return (
    <QueryProvider>
      <GroupRolesManager />
    </QueryProvider>
  )
}
