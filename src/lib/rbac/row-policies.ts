import { randomBytes } from "node:crypto"
import { escapeIdentifier, escapeLiteral, type PoolClient } from "pg"
import { GroupRoleError } from "@/lib/rbac/group-roles"

// Row-level rules, as real Postgres row-level security (RLS) policies.
// Used by table-permissions.ts, so they're read and saved through the same
// /api/rbac/tables/[table]/permissions endpoint as the column permissions.
//
// How it works, in short:
//   - Row-level security is switched on per table. Once on, a group role
//     only sees / changes rows matching at least one of its rules for that
//     action - a role with no rule for an action gets no rows for it.
//   - The table's owner (the user this app connects as) is not affected,
//     so the app itself keeps seeing every row.
//
// A rule is "<column> <operator> <values>" for the actions ticked on it
// (read / create / update / delete), built from checked pieces - never raw
// SQL - e.g. "read, update only rows where academicClassId is one of
// ADC00001, ADC00002".
//
// A Postgres policy covers exactly one action, so one rule is stored as one
// policy per ticked action. Each of those policies carries a tagged comment
// with the rule's id and pieces - that's how they're grouped back into one
// rule, and how only rules made here are ever touched.
const POLICY_TAG = "podlet-rbac-row-policy"

// Read, update, delete, create - the order the UI shows them in, and the
// order a rule's "commands" always come back in.
export const POLICY_COMMANDS = ["SELECT", "UPDATE", "DELETE", "INSERT"] as const
export const POLICY_OPERATORS = ["equals", "not_equals", "one_of", "is_current_user"] as const
const MAX_VALUES = 50

// "is_current_user" compares the column with this setting, which the code
// running a query as a group role sets for that one transaction:
//   BEGIN;
//   SET LOCAL ROLE teacher;
//   SELECT set_config('app.user_id', 'USR00002', true);
//   SELECT * FROM "Students";
//   COMMIT;
// See as-group-role.ts. Not set (or set to '') matches no row, so a query
// that forgets it sees nothing rather than everything.
export const APP_USER_SETTING = "app.user_id"

export type PolicyCommand = (typeof POLICY_COMMANDS)[number]
export type PolicyOperator = (typeof POLICY_OPERATORS)[number]

// One rule as sent by a client. "id" is set for a rule that already exists
// and left out for a new one.
export interface RowPolicyDraft {
  id?: string
  commands: PolicyCommand[] // SELECT = read, INSERT = create, UPDATE, DELETE
  column: string
  operator: PolicyOperator
  values: string[] // exactly one for equals / not_equals, none for is_current_user
}

export interface RowPolicy extends RowPolicyDraft {
  id: string
  role: string
  condition: string // the SQL Postgres stores, for reference
}

// What each policy's comment holds (one policy = one action of a rule).
interface StoredPolicy {
  id: string
  role: string
  command: PolicyCommand
  column: string
  operator: PolicyOperator
  values: string[]
}

const tableSql = (table: string) => `public.${escapeIdentifier(table)}`

export async function readRowSecurity(client: PoolClient, table: string): Promise<boolean> {
  const result = await client.query<{ enabled: boolean }>(
    `SELECT relrowsecurity AS enabled FROM pg_class WHERE oid = to_regclass(format('public.%I', $1::text))`,
    [table]
  )
  return result.rows[0]?.enabled ?? false
}

export async function setRowSecurity(client: PoolClient, table: string, enabled: boolean): Promise<void> {
  await client.query(`ALTER TABLE ${tableSql(table)} ${enabled ? "ENABLE" : "DISABLE"} ROW LEVEL SECURITY`)
}

// Every policy made here on this table, one entry per policy (per action).
async function readStoredPolicies(
  client: PoolClient,
  table: string
): Promise<(StoredPolicy & { name: string; condition: string })[]> {
  const result = await client.query<{ name: string; condition: string | null; check: string | null; comment: string }>(
    `SELECT p.polname AS name,
            pg_get_expr(p.polqual, p.polrelid) AS condition,
            pg_get_expr(p.polwithcheck, p.polrelid) AS check,
            obj_description(p.oid, 'pg_policy') AS comment
       FROM pg_policy p
      WHERE p.polrelid = to_regclass(format('public.%I', $1::text))
        AND obj_description(p.oid, 'pg_policy') LIKE $2
      ORDER BY p.polname`,
    [table, `${POLICY_TAG}%`]
  )
  return result.rows.map((row) => ({
    ...(JSON.parse(row.comment.slice(POLICY_TAG.length).trim()) as StoredPolicy),
    name: row.name,
    condition: row.condition ?? row.check ?? "",
  }))
}

// Every rule made here on this table, for every role - the per-action
// policies grouped back into one rule each.
export async function readRowPolicies(client: PoolClient, table: string): Promise<RowPolicy[]> {
  const rules = new Map<string, RowPolicy>()
  for (const policy of await readStoredPolicies(client, table)) {
    const rule = rules.get(policy.id)
    if (rule) {
      rule.commands.push(policy.command)
      continue
    }
    rules.set(policy.id, {
      id: policy.id,
      role: policy.role,
      commands: [policy.command],
      column: policy.column,
      operator: policy.operator,
      values: policy.values,
      condition: policy.condition,
    })
  }
  // Always in POLICY_COMMANDS order.
  for (const rule of rules.values()) {
    rule.commands.sort((a, b) => POLICY_COMMANDS.indexOf(a) - POLICY_COMMANDS.indexOf(b))
  }
  return [...rules.values()]
}

// Makes the role's rules on this table match "wanted":
//   - its rules missing from the list (by id) are removed,
//   - a kept rule gets policies added / removed so its actions match the
//     ticked ones (its column, operator and values never change - change
//     those by removing the rule and adding a new one),
//   - rules without an id are created.
export async function applyRowPolicies(
  client: PoolClient,
  table: string,
  columns: string[],
  role: string,
  wanted: RowPolicyDraft[]
): Promise<void> {
  const existing = (await readStoredPolicies(client, table)).filter((policy) => policy.role === role)
  const keptIds = new Set(wanted.map((draft) => draft.id).filter(Boolean))
  const unknown = [...keptIds].filter((id) => !existing.some((policy) => policy.id === id))
  if (unknown.length > 0) {
    throw new GroupRoleError(`"${role}" has no row rule ${unknown.map((id) => `"${id}"`).join(", ")} on "${table}".`, 400)
  }

  for (const policy of existing) {
    const draft = wanted.find((d) => d.id === policy.id)
    // Rule removed, or this action unticked on a kept rule.
    if (!draft || !validCommands(draft.commands).includes(policy.command)) {
      await client.query(`DROP POLICY ${escapeIdentifier(policy.name)} ON ${tableSql(table)}`)
    }
  }

  for (const draft of wanted) {
    if (draft.id) {
      // A kept rule: create policies only for newly ticked actions, from
      // the rule's own saved pieces.
      const saved = existing.find((policy) => policy.id === draft.id)!
      const have = existing.filter((policy) => policy.id === draft.id).map((policy) => policy.command)
      const commands = validCommands(draft.commands)
      if (commands.length === 0) continue // all unticked = rule removed above
      for (const command of commands.filter((c) => !have.includes(c))) {
        await createPolicy(client, table, { ...saved, command })
      }
      continue
    }
    const rule = validatePolicy(draft, columns)
    const id = randomBytes(3).toString("hex")
    for (const command of rule.commands) {
      await createPolicy(client, table, { id, role, command, column: rule.column, operator: rule.operator, values: rule.values })
    }
  }
}

async function createPolicy(client: PoolClient, table: string, policy: StoredPolicy) {
  const condition = buildCondition(policy, await columnType(client, table, policy.column))
  // e.g. "teachers_select_3f9a1c" - unique per table, under 63 chars.
  const name = escapeIdentifier(`${policy.role.slice(0, 40)}_${policy.command.toLowerCase()}_${policy.id}`)
  // Which clause Postgres wants depends on the action: rows being read /
  // updated / deleted are filtered by USING; rows being written (insert,
  // update's new values) are checked by WITH CHECK.
  const using = policy.command === "INSERT" ? "" : ` USING (${condition})`
  const check = policy.command === "INSERT" || policy.command === "UPDATE" ? ` WITH CHECK (${condition})` : ""
  await client.query(
    `CREATE POLICY ${name} ON ${tableSql(table)} AS PERMISSIVE FOR ${policy.command} TO ${escapeIdentifier(policy.role)}${using}${check}`
  )
  const stored: StoredPolicy = {
    id: policy.id,
    role: policy.role,
    command: policy.command,
    column: policy.column,
    operator: policy.operator,
    values: policy.values,
  }
  await client.query(`COMMENT ON POLICY ${name} ON ${tableSql(table)} IS ${escapeLiteral(`${POLICY_TAG} ${JSON.stringify(stored)}`)}`)
}

// Known actions only, each once.
function validCommands(commands: unknown): PolicyCommand[] {
  return Array.isArray(commands) ? POLICY_COMMANDS.filter((command) => commands.includes(command)) : []
}

function validatePolicy(input: Partial<RowPolicyDraft>, columns: string[]): Omit<RowPolicyDraft, "id"> {
  const commands = validCommands(input.commands)
  if (commands.length === 0) {
    throw new GroupRoleError("A row rule needs at least one action ticked (read, create, update or delete).", 400)
  }
  if (typeof input.column !== "string" || !columns.includes(input.column)) {
    throw new GroupRoleError(`A row rule's "column" must be one of this table's columns.`, 400)
  }
  if (!POLICY_OPERATORS.includes(input.operator as PolicyOperator)) {
    throw new GroupRoleError(`A row rule's "operator" must be one of ${POLICY_OPERATORS.join(", ")}.`, 400)
  }
  const values = Array.isArray(input.values)
    ? input.values.filter((v): v is string => typeof v === "string" && v.trim() !== "").map((v) => v.trim())
    : []
  // Compared with the signed-in user's id at query time - no value to type.
  if (input.operator === "is_current_user") {
    return { commands, column: input.column, operator: "is_current_user", values: [] }
  }
  if (values.length === 0) {
    throw new GroupRoleError(`A row rule on "${input.column}" needs at least one value.`, 400)
  }
  if (input.operator !== "one_of" && values.length !== 1) {
    throw new GroupRoleError(`"${input.operator}" takes exactly one value - use "one_of" for several.`, 400)
  }
  if (values.length > MAX_VALUES) {
    throw new GroupRoleError(`At most ${MAX_VALUES} values per row rule.`, 400)
  }
  return { commands, column: input.column, operator: input.operator as PolicyOperator, values }
}

// The column is quoted as an identifier and every value as a string
// literal, so nothing typed can become SQL of its own. Postgres converts
// the literal to the column's type (date, number, ...) - a value that
// doesn't fit is refused when the rule is created.
function buildCondition(policy: Pick<StoredPolicy, "column" | "operator" | "values">, type: string): string {
  const column = escapeIdentifier(policy.column)
  // The setting is text: cast it to the column's own type so number ids
  // work too. Unset or '' becomes NULL, which matches no row.
  if (policy.operator === "is_current_user") {
    return `${column} = NULLIF(current_setting(${escapeLiteral(APP_USER_SETTING)}, true), '')::${type}`
  }
  const values = policy.values.map(escapeLiteral)
  if (policy.operator === "equals") return `${column} = ${values[0]}`
  if (policy.operator === "not_equals") return `${column} <> ${values[0]}`
  return `${column} IN (${values.join(", ")})`
}

// The column's type as Postgres writes it, e.g. "text" or "bigint" -
// Postgres's own format_type output, so safe to put after "::".
async function columnType(client: PoolClient, table: string, column: string): Promise<string> {
  const result = await client.query<{ type: string }>(
    `SELECT format_type(a.atttypid, a.atttypmod) AS type
       FROM pg_attribute a
      WHERE a.attrelid = to_regclass(format('public.%I', $1::text)) AND a.attname = $2
        AND a.attnum > 0 AND NOT a.attisdropped`,
    [table, column]
  )
  if (!result.rows[0]) {
    throw new GroupRoleError(`"${table}" has no column "${column}".`, 400)
  }
  return result.rows[0].type
}
