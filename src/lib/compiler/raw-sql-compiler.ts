import type { FieldDefinition, FieldType } from "./sql-fields"

// A temporary, parallel compiler alongside compiler.ts's own DSL one -
// see route.ts's own "rawPipeline" switch. Takes a hand-written SQL
// string with "{{name}}" placeholders plus the exact same systemContext
// applyInputTypeGuard already builds for the DSL path, and produces
// real parameterized SQL - no new grammar, no tokenizer/parser of its
// own, just placeholder substitution driven by each variable's already-
// declared inputType shape.

// Types whose systemContext value is already rendered text (a SQL
// fragment or comma-separated list), not a scalar - these splice into
// the SQL verbatim instead of being bound as a parameter, since the
// value itself needs to stay live SQL (e.g. an ORDER BY clause), not a
// quoted string literal.
const RAW_TEXT_FIELD_TYPES = new Set<FieldType>(["FIELD_LIST", "CONDITION", "SORTING", "SORTING_LIST", "FIELD"])

export interface RawSqlCompileResult {
  sql: string
  params: unknown[]
}

function quoteIdent(name: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
    throw new Error(`raw-sql-compiler: invalid identifier "${name}"`)
  }
  return `"${name}"`
}

// Matches compiler.ts's own quoteOutputLabel exactly - every row key
// this whole app already expects is "alias.column" (e.g. "U.id"), not
// Postgres's own default unlabeled column name, so the frontend's own
// row[column] lookups keep working unchanged against a raw-SQL query.
function quoteOutputLabel(alias: string, column: string): string {
  quoteIdent(alias)
  quoteIdent(column)
  return `"${alias}.${column}"`
}

// "U.id,U.email" -> `"U"."id" AS "U.id", "U"."email" AS "U.email"` - the
// one FIELD_LIST shape lib/query/request.ts ever actually produces (see
// readableFields's own ".map"), safe to convert mechanically since every
// field in it already passed the guard's own canRead check.
function renderFieldList(value: string): string {
  return value
    .split(",")
    .map((fieldRef) => {
      const [alias, column] = fieldRef.split(".")
      if (!alias || !column) {
        throw new Error(`raw-sql-compiler: invalid field "${fieldRef}" (expected "alias.column")`)
      }
      return `${quoteIdent(alias)}.${quoteIdent(column)} AS ${quoteOutputLabel(alias, column)}`
    })
    .join(", ")
}

// "U.email" -> `"U"."email"` - the one FIELD shape lib/query/request.ts
// ever produces (see its own "FIELD" case), already validated against
// readableFields there. No output label needed (unlike FIELD_LIST) -
// distinct-values's own frontend consumer just reads whichever single
// value comes back (Object.values(row)[0]), not a named key.
function renderField(value: string): string {
  const [alias, column] = value.split(".")
  if (!alias || !column) {
    throw new Error(`raw-sql-compiler: invalid field "${value}" (expected "alias.column")`)
  }
  return `${quoteIdent(alias)}.${quoteIdent(column)}`
}

// "U.id:asc,U.name:desc" -> `"U"."id" ASC, "U"."name" DESC` - the one
// SORTING_LIST/SORTING shape lib/query/request.ts ever actually produces
// (see its own "SORTING_LIST" case), safe to convert mechanically since
// every field name in it already passed the guard's own readableFields
// check and every direction is a literal "asc"/"desc".
function renderSortingList(value: string): string {
  return value
    .split(",")
    .map((entry) => {
      const [fieldRef, direction] = entry.split(":").map((part) => part.trim())
      const directionUpper = direction?.toUpperCase()
      if (directionUpper !== "ASC" && directionUpper !== "DESC") {
        throw new Error(`raw-sql-compiler: invalid sort direction in "${entry}"`)
      }
      const [alias, column] = fieldRef.split(".")
      if (!alias || !column) {
        throw new Error(`raw-sql-compiler: invalid sort field "${fieldRef}" (expected "alias.column")`)
      }
      return `${quoteIdent(alias)}.${quoteIdent(column)} ${directionUpper}`
    })
    .join(", ")
}

// Splits "text" on every top-level occurrence of "delimiter" - "top-
// level" meaning outside both a paren group and a double-quoted literal,
// so neither a nested "(...)" group nor a literal value that happens to
// contain the delimiter text (a search for "cats AND dogs", say) gets
// split in the wrong place. Shared by the two condition-grammar levels
// below (" AND " between top-level terms, " OR " inside one parenthesized
// group) - client-conditions.ts's own buildClientConditions never nests
// a group inside another, so one level of paren-depth tracking is all
// either caller ever needs.
function splitTopLevel(text: string, delimiter: string): string[] {
  const parts: string[] = []
  let depth = 0
  let inQuote = false
  let current = ""
  let i = 0
  while (i < text.length) {
    const char = text[i]
    if (inQuote) {
      current += char
      if (char === "\\" && i + 1 < text.length) {
        // An escaped char (\\ or \") - consume both so the second one
        // (e.g. the quote in \") never flips "inQuote" off early.
        current += text[i + 1]
        i += 2
        continue
      }
      if (char === '"') {
        inQuote = false
      }
      i += 1
      continue
    }
    if (char === '"') {
      inQuote = true
      current += char
      i += 1
      continue
    }
    if (char === "(") depth += 1
    if (char === ")") depth -= 1
    if (depth === 0 && text.startsWith(delimiter, i)) {
      parts.push(current)
      current = ""
      i += delimiter.length
      continue
    }
    current += char
    i += 1
  }
  parts.push(current)
  return parts
}

// "(U.name = "a" OR U.email = "a")" -> `U.name = "a" OR U.email = "a"` -
// only strips a wrapping "(...)" that actually spans the WHOLE string
// (tracked via depth, same reasoning as splitTopLevel), not e.g.
// "(a) OR (b)" which starts and ends with a paren but isn't one group.
function stripOuterParens(text: string): string {
  if (!text.startsWith("(") || !text.endsWith(")")) {
    return text
  }
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth += 1
    if (text[i] === ")") {
      depth -= 1
      if (depth === 0 && i < text.length - 1) {
        return text
      }
    }
  }
  return text.slice(1, -1)
}

// Reverses client-conditions.ts's own escapeConditionLiteral - every
// "\X" two-character sequence it ever produces (either "\\" for a
// literal backslash or "\"" for a literal quote) collapses back to just
// "X", left-to-right, with no risk of re-grouping a run of backslashes
// wrong (each escaped pair is consumed as a unit before the next one is
// considered).
function unescapeConditionLiteral(value: string): string {
  return value.replace(/\\(.)/g, "$1")
}

// One `field OP "literal"` clause - the only shape buildClientConditions
// ever emits at the leaves of its own AND/OR structure ("field" already
// "alias.column", "OP" either "=" or "LIKE", "literal" double-quoted
// with backslash/quote escaping). Pushes the literal as a real bound
// parameter (never spliced into the SQL text) - this is client-
// submitted search/filter input, the one place in this file that
// actually touches untrusted string content.
function renderConditionClause(clause: string, params: unknown[]): string {
  const match = clause.match(/^(\S+)\s+(=|LIKE)\s+"((?:\\.|[^"\\])*)"$/)
  if (!match) {
    throw new Error(`raw-sql-compiler: can't parse client condition clause "${clause}"`)
  }
  const [, field, operator, rawLiteral] = match
  const [alias, column] = field.split(".")
  if (!alias || !column) {
    throw new Error(`raw-sql-compiler: invalid condition field "${field}" (expected "alias.column")`)
  }
  params.push(unescapeConditionLiteral(rawLiteral))
  const columnRef = `${quoteIdent(alias)}.${quoteIdent(column)}`
  // LIKE ("~~") only exists for text-like operands - client-conditions.ts's
  // own generic "search every known column" builder (UniqueFieldDropdown's
  // search box, scoped to "*") has no idea which columns are actually
  // uuid/boolean/timestamp, so it LIKEs all of them indiscriminately. Cast
  // the column to text first so searching matches its printed form (e.g.
  // a uuid's own hyphenated string) instead of erroring - "column does not
  // exist: uuid ~~ unknown" is exactly this, hit the moment a search spans
  // a table with any non-text column. "=" needs no cast: Postgres already
  // infers a bound parameter's type from the column it's compared against.
  // LIKE runs as ILIKE: searching "rahul" should find "Rahul".
  return operator === "LIKE" ? `${columnRef}::text ILIKE $${params.length}` : `${columnRef} ${operator} $${params.length}`
}

// The one CONDITION shape lib/query/request.ts's own "CONDITION"+"client"
// case can ever actually produce (see its own comment - "system"-sourced
// never gets this far, always undefined) - a flat AND of (optionally
// parenthesized) OR-groups of renderConditionClause's own leaves, exactly
// client-conditions.ts's own buildClientConditions grammar. Translating
// it here (compile time) rather than teaching Postgres the DSL's own
// quoting is what lets every "{{name}}" literal end up as a real bound
// parameter instead of text spliced into the query.
function renderConditionText(value: string, params: unknown[]): string {
  return splitTopLevel(value, " AND ")
    .map((andPart) => {
      const orParts = splitTopLevel(stripOuterParens(andPart.trim()), " OR ").map((orPart) =>
        renderConditionClause(orPart.trim(), params)
      )
      return orParts.length > 1 ? `(${orParts.join(" OR ")})` : orParts[0]
    })
    .join(" AND ")
}

// Removes one optional, already-undefined token from "sql", along with
// whichever enclosing fragment it was only ever meaningful as part of -
// covers the two shapes this file's own templates actually use:
//   - an UPDATE's own SET-list entry ("column" = {{name}}), dropped
//     along with its own comma - a column update.ts/compiler.ts's own
//     generateUpdate already treats as "missing = not part of the
//     query," never set to NULL or left as a stray syntax error
//   - a WHERE/ON clause's own AND-chain term ({{name}} AND ...), same
//     removal rule as always
// Falls back to "TRUE" only if the token stood completely alone with
// nothing on either side to remove it with (the sole condition in its
// own clause).
function removeOptionalToken(sql: string, name: string): string {
  const escapedToken = `{{${name}}}`.replace(/[{}]/g, "\\$&")

  const setEntryTrailingComma = new RegExp(`"\\w+"\\s*=\\s*${escapedToken}\\s*,\\s*`)
  const setEntryLeadingComma = new RegExp(`,\\s*"\\w+"\\s*=\\s*${escapedToken}`)
  if (setEntryTrailingComma.test(sql)) {
    return sql.replace(setEntryTrailingComma, "")
  }
  if (setEntryLeadingComma.test(sql)) {
    return sql.replace(setEntryLeadingComma, "")
  }

  const withAndAfter = new RegExp(`${escapedToken}\\s+AND\\s+`, "g")
  const withAndBefore = new RegExp(`\\s+AND\\s+${escapedToken}`, "g")
  if (withAndAfter.test(sql)) {
    return sql.replace(withAndAfter, "")
  }
  if (withAndBefore.test(sql)) {
    return sql.replace(withAndBefore, "")
  }

  return sql.replaceAll(`{{${name}}}`, "TRUE")
}

export function compileRawSql(
  sql: string,
  inputType: Record<string, FieldDefinition> | undefined,
  systemContext: Record<string, unknown>
): RawSqlCompileResult {
  const byVariable = new Map<string, FieldDefinition>()
  for (const definition of Object.values(inputType ?? {})) {
    byVariable.set(definition.variable, definition)
  }

  // Resolves to "resolveVariable" (compiler.ts)/"systemContextKeyFor"
  // (lib/query/request.ts)'s own rule - a leading "_" is an "optional"
  // marker on the pipeline-local name, stripped before the systemContext
  // lookup, not part of the actual key.
  function systemContextValue(name: string): unknown {
    const key = name.startsWith("_") ? name.slice(1) : name
    return systemContext[key]
  }

  const tokenNames = new Set<string>()
  for (const match of sql.matchAll(/\{\{(\w+)\}\}/g)) {
    tokenNames.add(match[1])
  }

  const params: unknown[] = []
  let result = sql

  for (const name of tokenNames) {
    const definition = byVariable.get(name)
    const isRawText = Boolean(definition && RAW_TEXT_FIELD_TYPES.has(definition.type))
    const value = systemContextValue(name)

    // "required" (same field applyInputTypeGuard itself already enforces
    // for a TEXT/TEXT_LIST value) is what decides whether a missing
    // value is droppable here - not the field's type. An UPDATE's own
    // partial fields (every one of its SET-list entries except the row
    // id itself) are never "required" for exactly this reason: only the
    // ones actually sent should end up in the query at all.
    if (typeof value === "undefined") {
      if (definition?.required) {
        throw new Error(`raw-sql-compiler: "${name}" is required but has no value`)
      }
      result = removeOptionalToken(result, name)
      continue
    }

    if (isRawText) {
      if (typeof value !== "string") {
        throw new Error(`raw-sql-compiler: "${name}" must resolve to a string (got ${typeof value})`)
      }
      let rendered: string
      switch (definition?.type) {
        case "FIELD_LIST":
          rendered = renderFieldList(value)
          break
        case "FIELD":
          rendered = renderField(value)
          break
        case "SORTING_LIST":
        case "SORTING":
          rendered = renderSortingList(value)
          break
        case "CONDITION":
          // A non-empty value here is written in the DSL's own condition
          // syntax (double-quoted literals, a custom LIKE form - see
          // client-conditions.ts), not valid Postgres SQL - translated
          // via renderConditionText rather than spliced in verbatim,
          // since splicing would be silently wrong (quietly runs, wrong
          // results or a syntax error, never a clean failure) and
          // wouldn't parameterize the client's own literal values.
          rendered = renderConditionText(value, params)
          break
        default:
          rendered = value
      }
      result = result.replaceAll(`{{${name}}}`, rendered)
      continue
    }

    // A "ROW_LIST"'s already-cleaned rows (see lib/query/request.ts's own
    // "ROW_LIST" case) - bound as ONE jsonb parameter, for the query to
    // unpack itself (e.g. jsonb_to_recordset({{rows}})). Left as a plain
    // JS array, pg would send it as a Postgres array literal instead.
    if (definition?.type === "ROW_LIST") {
      if (!Array.isArray(value)) {
        throw new Error(`raw-sql-compiler: "${name}" must resolve to an array (got ${typeof value})`)
      }
      params.push(JSON.stringify(value))
      result = result.replaceAll(`{{${name}}}`, `$${params.length}::jsonb`)
      continue
    }

    // A plain scalar value - bound as a real parameter.
    params.push(value)
    result = result.replaceAll(`{{${name}}}`, `$${params.length}`)
  }

  return { sql: result.trim(), params }
}
