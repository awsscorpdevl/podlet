import { getPool } from "@/lib/db/pool"
import { PODLET_ADMIN_ROLE, RbacRuntimeError } from "@/lib/rbac/as-group-role"

// Database group roles - read only in podlet. Roles, and what each may do
// (table/column permissions, row policies), are created by the admin in
// orchestration's Access page: a role without policies would be useless,
// so both are made in the same place. podlet only lists the roles, to give
// users scopes in them (scopes.ts).

// The tag orchestration puts on the roles it creates.
const ROLE_TAG = "podlet-rbac-group-role"

export interface Role {
  name: string
  createdHere: boolean // tagged: made by orchestration, not by hand
  memberCount: number
}

/**
 * Every group role: a custom NOLOGIN role that isn't a superuser, Postgres's
 * own (pg_*) or Neon's - the same list orchestration shows. memberCount
 * leaves out the app's own DB user (it's a member of every role it made).
 */
// podlet_admin (podlet's own login, the top role) is listed too, so a user
// can be given scopes as it (for its "in scope of" row rules).
export { PODLET_ADMIN_ROLE }

export async function listRoles(): Promise<Role[]> {
  const result = await getPool().query<Role>(
    `SELECT r.rolname AS name,
            COALESCE(shobj_description(r.oid, 'pg_authid') LIKE $1, false) AS "createdHere",
            (SELECT count(*) FROM pg_auth_members m
              WHERE m.roleid = r.oid
                AND m.member <> (SELECT oid FROM pg_roles WHERE rolname = current_user))::int AS "memberCount"
       FROM pg_roles r
      WHERE (NOT r.rolcanlogin OR r.rolname = $2) AND NOT r.rolsuper AND r.oid >= 16384
        AND r.rolname NOT LIKE 'pg\\_%' AND r.rolname NOT LIKE 'neon%'
      ORDER BY (r.rolname = $2) DESC, r.rolname`,
    [`${ROLE_TAG}%`, PODLET_ADMIN_ROLE]
  )
  return result.rows
}

export async function requireRole(name: string) {
  if (!(await listRoles()).some((role) => role.name === name)) {
    throw new RbacRuntimeError(`No role named "${name}" - roles are created in orchestration's Access page.`, 404)
  }
}
