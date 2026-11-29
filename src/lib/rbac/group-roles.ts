import { escapeIdentifier } from "pg"
import { getPool } from "@/lib/db/pool"

// Postgres "group roles": roles that can't log in (NOLOGIN) and exist only
// to hold permissions that users are then given by membership.
//
// The database already has group roles this app must never touch -
// Postgres's own (pg_*), Neon's (neon_superuser, ...) and anything else
// someone made by hand. So every role created here is tagged with a fixed
// comment, and the list only ever shows roles carrying that tag:
//   created here  -> has the tag -> listed
//   anything else -> no tag      -> invisible to this API
const APP_ROLE_TAG = "podlet-rbac-group-role"

// Lowercase letters, digits and "_", starting with a letter, 3-63 chars
// (63 is Postgres's name limit). Keeps names plain - no quoting surprises.
const NAME_PATTERN = /^[a-z][a-z0-9_]{2,62}$/

// Prefixes Postgres and Neon use for their own roles - refused even if
// no such role exists yet, so this API can never create a look-alike.
const RESERVED_PREFIXES = ["pg_", "neon", "cloud_admin", "supabase", "rds"]

export interface GroupRole {
  name: string
  createdAt: string | null
  // How many roles/users are members of (have been granted) this role.
  memberCount: number
}

export class GroupRoleError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message)
  }
}

export function validateGroupRoleName(name: unknown): string {
  if (typeof name !== "string" || !NAME_PATTERN.test(name)) {
    throw new GroupRoleError(
      `"name" must be 3-63 characters: lowercase letters, digits and "_", starting with a letter (e.g. "teachers").`,
      400
    )
  }
  if (RESERVED_PREFIXES.some((prefix) => name.startsWith(prefix))) {
    throw new GroupRoleError(`"${name}" starts with a name reserved for Postgres/Neon roles - pick another name.`, 400)
  }
  return name
}

// Every group role this app created, oldest first.
//
// "memberCount" leaves out this app's own database user: since Postgres 16,
// whoever creates a role (here the app's connection user) is automatically
// made a member of it so it can manage it. That isn't a real member, and
// counting it would make every role look "in use".
export async function listGroupRoles(): Promise<GroupRole[]> {
  const result = await getPool().query<{ name: string; comment: string; memberCount: number }>(
    `SELECT r.rolname AS name,
            shobj_description(r.oid, 'pg_authid') AS comment,
            (SELECT count(*)
               FROM pg_auth_members m
              WHERE m.roleid = r.oid
                AND m.member <> (SELECT oid FROM pg_roles WHERE rolname = current_user))::int AS "memberCount"
       FROM pg_roles r
      WHERE NOT r.rolcanlogin
        AND shobj_description(r.oid, 'pg_authid') LIKE $1
      ORDER BY r.oid`,
    [`${APP_ROLE_TAG}%`]
  )
  return result.rows.map((row) => ({
    name: row.name,
    createdAt: readCreatedAt(row.comment),
    memberCount: row.memberCount,
  }))
}

// What the list endpoint accepts - all optional.
export interface GroupRoleListOptions {
  search?: string // part of the name, any case
  members?: "with" | "without" // only roles that do / don't have members
  sortBy?: "name" | "createdAt" | "memberCount"
  sortDirection?: "asc" | "desc"
  page?: number // 1-based
  limit?: number
}

export interface GroupRolePage {
  groupRoles: GroupRole[]
  total: number // matching roles across all pages
  page: number
  limit: number
}

const DEFAULT_LIMIT = 10
const MAX_LIMIT = 100

// Search, filter, sort and page the list. Done in plain code rather than
// SQL on purpose: an app has a handful of group roles, not thousands, and
// this way each step reads as one line.
export async function queryGroupRoles(options: GroupRoleListOptions): Promise<GroupRolePage> {
  const limit = Math.min(Math.max(options.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT)
  const search = options.search?.trim().toLowerCase()
  const direction = options.sortDirection === "desc" ? -1 : 1
  const sortBy = options.sortBy ?? "createdAt"

  const matching = (await listGroupRoles())
    .filter((role) => !search || role.name.toLowerCase().includes(search))
    .filter((role) => options.members !== "with" || role.memberCount > 0)
    .filter((role) => options.members !== "without" || role.memberCount === 0)
    .sort((a, b) => direction * compare(a[sortBy], b[sortBy]))

  // A page past the end (e.g. after deleting the last row of the last page)
  // falls back to the last page that has rows.
  const lastPage = Math.max(Math.ceil(matching.length / limit), 1)
  const page = Math.min(Math.max(options.page ?? 1, 1), lastPage)
  return {
    groupRoles: matching.slice((page - 1) * limit, page * limit),
    total: matching.length,
    page,
    limit,
  }
}

function compare(a: string | number | null, b: string | number | null): number {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a < b ? -1 : 1
}

// Creates a NOLOGIN role and tags it, in one transaction - either both
// happen or neither, so there's never an untagged role this API made but
// can't see.
export async function createGroupRole(name: string): Promise<GroupRole> {
  const client = await getPool().connect()
  try {
    const existing = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [name])
    if (existing.rowCount) {
      throw new GroupRoleError(`A role named "${name}" already exists.`, 409)
    }

    const createdAt = new Date().toISOString()
    // A role name can't be a $1 parameter in Postgres, so it's quoted with
    // escapeIdentifier (on top of NAME_PATTERN already allowing only
    // a-z, 0-9 and "_"). The comment is a plain string literal.
    const role = escapeIdentifier(name)
    await client.query("BEGIN")
    await client.query(`CREATE ROLE ${role} NOLOGIN`)
    // Lets the app's own DB user "SET LOCAL ROLE" into it (as-group-role.ts).
    // Postgres makes the creator a member that may manage the role but not
    // switch to it; INHERIT FALSE keeps the role's permissions from adding to
    // the app user's own.
    await client.query(`GRANT ${role} TO CURRENT_USER WITH SET TRUE, INHERIT FALSE`)
    await client.query(`COMMENT ON ROLE ${role} IS '${APP_ROLE_TAG} created=${createdAt}'`)
    await client.query("COMMIT")
    return { name, createdAt, memberCount: 0 }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {})
    // Two requests creating the same name at once - the second loses here.
    if ((error as { code?: string }).code === "42710") {
      throw new GroupRoleError(`A role named "${name}" already exists.`, 409)
    }
    throw error
  } finally {
    client.release()
  }
}

// Drops one group role - only if this app created it (it carries the tag),
// so a Postgres/Neon role, or any role made elsewhere, can never be
// deleted through here even by typing its name. A role that still has
// members is refused: removing it would silently take those members'
// permissions away.
export async function deleteGroupRole(name: string): Promise<void> {
  const roles = await listGroupRoles()
  const role = roles.find((r) => r.name === name)
  if (!role) {
    throw new GroupRoleError(`No group role named "${name}" was created here.`, 404)
  }
  if (role.memberCount > 0) {
    throw new GroupRoleError(
      `"${name}" still has ${role.memberCount} member${role.memberCount === 1 ? "" : "s"} - remove them first.`,
      409
    )
  }
  try {
    await getPool().query(`DROP ROLE ${escapeIdentifier(name)}`)
  } catch (error) {
    // The role still has privileges or row rules on tables (or owns something).
    if ((error as { code?: string }).code === "2BP01") {
      throw new GroupRoleError(
        `"${name}" still has table permissions or row rules - remove them (Team → Tables) before deleting it.`,
        409
      )
    }
    throw error
  }
}

function readCreatedAt(comment: string): string | null {
  return /created=(\S+)/.exec(comment)?.[1] ?? null
}
