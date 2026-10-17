// Compiler v2 (restarted again) - Tokenizer -> Parser -> CodeGeneration
// for a flat clause language, no wrapper around the whole chunk:
//
//   FROM(AcademicClass AS AC),
//   LOOKUP(AC.id = Students.academicClassId) AS S,
//   SELECT({{permittedFields}}),
//   CONDITION({{roleCondition}} AND S.studentId = {{userId}} AND AC.id = {{academicClassId}})
//
// FROM declares the base table + alias (exactly one, must come first).
// LOOKUP(anchorAlias.column = newTable.column) AS alias reads like a
// VLOOKUP: the left side must already be a declared alias; the right
// side names a fresh table (its real name) and the column being
// matched on it; "AS alias" names that fresh table going forward -
// once something has an alias, everything below only ever refers to it
// by that alias.
// SELECT and CONDITION each accept either their literal form, or a
// single "{{name}}" variable whose resolved *text* is parsed with that
// exact same grammar - a dynamic SELECT list or a dynamic condition are
// both just "the same language, value known later" rather than a
// different mechanism.
// Every "{{name}}" here (this rebuild has no declared "input"/"system"
// split yet) is resolved from one trusted systemContext and is always
// required - a missing value throws rather than silently becoming
// "no restriction," since several of these (permittedFields,
// roleCondition) are permission-shaping.

// ---------------------------------------------------------------------
// 1. TOKENIZER

type TokenType = "LPAREN" | "RPAREN" | "COMMA" | "DOT" | "COLON" | "EQUALS" | "NOT_EQUALS" | "STAR" | "IDENT" | "VARIABLE" | "NUMBER" | "STRING" | "EOF"

interface Token {
  type: TokenType
  value?: string | number
}

class TokenizerV2 {
  private pos = 0
  private source = ""

  tokenize(source: string): Token[] {
    this.source = source
    this.pos = 0
    const tokens: Token[] = []
    for (;;) {
      this.skipWhitespace()
      if (this.pos >= this.source.length) {
        tokens.push({ type: "EOF" })
        return tokens
      }
      tokens.push(this.nextToken())
    }
  }

  private skipWhitespace(): void {
    while (this.pos < this.source.length && /\s/.test(this.source[this.pos])) {
      this.pos++
    }
  }

  private nextToken(): Token {
    const ch = this.source[this.pos]

    if (ch === "(") {
      this.pos++
      return { type: "LPAREN" }
    }
    if (ch === ")") {
      this.pos++
      return { type: "RPAREN" }
    }
    if (ch === ",") {
      this.pos++
      return { type: "COMMA" }
    }
    if (ch === ".") {
      this.pos++
      return { type: "DOT" }
    }
    if (ch === ":") {
      this.pos++
      return { type: "COLON" }
    }
    if (ch === "=") {
      this.pos++
      return { type: "EQUALS" }
    }
    if (ch === "<" && this.source[this.pos + 1] === ">") {
      this.pos += 2
      return { type: "NOT_EQUALS" }
    }
    if (ch === "*") {
      this.pos++
      return { type: "STAR" }
    }
    if (ch === "{" && this.source[this.pos + 1] === "{") {
      this.pos += 2
      const name = this.readIdentChars()
      if (name.length === 0) {
        throw new Error(`expected a name after "{{" at position ${this.pos}`)
      }
      if (this.source[this.pos] !== "}" || this.source[this.pos + 1] !== "}") {
        throw new Error(`expected "}}" to close variable "{{${name}" at position ${this.pos}`)
      }
      this.pos += 2
      return { type: "VARIABLE", value: name }
    }
    if (ch === '"' || ch === "'") {
      return this.readString(ch)
    }
    if (/[a-zA-Z_]/.test(ch)) {
      return { type: "IDENT", value: this.readIdentChars() }
    }
    if (/[0-9]/.test(ch)) {
      return this.readNumber()
    }

    throw new Error(`unexpected character "${ch}" at position ${this.pos}`)
  }

  // "\\" escapes the next character literally (so a string can embed
  // its own quote character, or a backslash) - needed for any string
  // built from arbitrary user input, like a search term rather than a
  // literal a chunk author typed.
  private readString(quote: string): Token {
    this.pos++
    let value = ""
    while (this.pos < this.source.length && this.source[this.pos] !== quote) {
      if (this.source[this.pos] === "\\" && this.pos + 1 < this.source.length) {
        value += this.source[this.pos + 1]
        this.pos += 2
        continue
      }
      value += this.source[this.pos]
      this.pos++
    }
    if (this.pos >= this.source.length) {
      throw new Error(`unterminated string literal starting at position ${this.pos - value.length - 1}`)
    }
    this.pos++
    return { type: "STRING", value }
  }

  private readIdentChars(): string {
    let value = ""
    while (this.pos < this.source.length && /[a-zA-Z0-9_]/.test(this.source[this.pos])) {
      value += this.source[this.pos]
      this.pos++
    }
    return value
  }

  private readNumber(): Token {
    let value = ""
    while (this.pos < this.source.length && /[0-9]/.test(this.source[this.pos])) {
      value += this.source[this.pos]
      this.pos++
    }
    return { type: "NUMBER", value: Number(value) }
  }
}

// ---------------------------------------------------------------------
// 2. PARSER

export interface ColumnRef {
  alias: string
  column: string
}

export interface FromClause {
  table: string
  alias: string
}

export type JoinType = "INNER" | "LEFT" | "RIGHT" | "FULL"

export interface LookupClause {
  anchor: ColumnRef
  toTable: string
  toColumn: string
  alias: string
  joinType: JoinType
}

// COUNT(DISTINCT ...)'s target is either a literal "alias.column" or a
// "{{name}}" variable whose resolved TEXT is re-parsed as a column ref
// (same "dynamic text, same grammar" pattern as everywhere else in
// this language) - never a bound value, since it names a column, not
// data.
export type CountDistinctTarget = { kind: "column"; ref: ColumnRef } | { kind: "variable"; name: string }

export type SelectEntry =
  | { kind: "wildcard" }
  | { kind: "aliasWildcard"; alias: string }
  | { kind: "column"; ref: ColumnRef; output: string }
  | { kind: "count"; output: string }
  | { kind: "countDistinct"; target: CountDistinctTarget; output: string }

export type SelectArg =
  | { kind: "static"; entries: SelectEntry[]; distinct: boolean }
  | { kind: "variable"; name: string; distinct: boolean }

// Each alias's real column names, supplied by the caller (which fetches
// them however it likes - e.g. from information_schema) so "*"/
// "alias.*" can expand into concrete, alias-prefixed columns by
// default, even for a single table with no join. compiler.ts never
// touches a database itself - it only ever reads this map.
export type AliasSchema = Record<string, string[]>

// "literal" is a quoted string written directly in the DSL text (e.g.
// a dynamic CONDITION's own resolved text, built by something like the
// permission guard) - always bound as a real query parameter in
// codegen, never pasted into the SQL string. This is what lets a chunk
// of DSL text be fully "ready" (no further "{{name}}" to resolve)
// while still never inlining a value into SQL.
// "boolean" (TRUE/FALSE) and the two generator functions (UUID()/
// NOW()) are all server-decided values, never client input - "boolean"
// still binds as a real parameter like "literal" does, but
// "generatedUuid"/"currentTimestamp" render straight into the SQL text
// as gen_random_uuid()/now() (nothing to bind - there's no value to
// bind until Postgres itself generates one at execution time).
export type ConditionOperand =
  | { kind: "column"; ref: ColumnRef }
  | { kind: "variable"; name: string }
  | { kind: "literal"; value: string }
  | { kind: "boolean"; value: boolean }
  | { kind: "generatedUuid" }
  | { kind: "currentTimestamp" }

export interface ComparisonNode {
  kind: "comparison"
  left: ConditionOperand
  right: ConditionOperand
  // "=" (the only form this grammar had until "<>" was added) or "<>" -
  // kept as an explicit field rather than a second ConditionNode kind
  // since the two share every other property; a dedicated "notEquals"
  // kind would just be this same struct with one more "if" to route to.
  operator: "=" | "<>"
}

// "left IN right" - "right" is expected to resolve to an array value
// (almost always a "{{name}}" variable, never a literal list in the
// DSL text itself - there's no bracketed-list syntax in this grammar).
// Generates "left = ANY(right)", binding the whole array as one
// parameter rather than one param per value or an OR-chain of
// equalities.
export interface InNode {
  kind: "in"
  left: ConditionOperand
  right: ConditionOperand
}

// "left LIKE right" - generates "left ILIKE right" (always
// case-insensitive; there's no separate case-sensitive form in this
// grammar, since the one thing that currently needs this - free-text
// search - never wants case sensitivity).
export interface LikeNode {
  kind: "like"
  left: ConditionOperand
  right: ConditionOperand
}

// "(term OR term OR ...)" - the one bit of OR this grammar allows.
// CONDITION(...) itself is still a flat AND-chain (parseConditionTerms
// hasn't changed), but a parenthesized group is one more kind of term
// in that chain, so "match if ANY of these matches" (e.g. a free-text
// search across every readable field) doesn't need a full
// boolean-expression grammar.
export interface OrGroupNode {
  kind: "orGroup"
  terms: ConditionNode[]
}

// A bare "{{name}}" term (not used as a comparison operand) - resolved
// and re-parsed by CodeGeneration once its value exists, using the
// same condition grammar, seeded with the aliases in scope where it
// appeared.
export interface DynamicConditionNode {
  kind: "dynamic"
  name: string
  aliases: Set<string>
}

// "operand IS NULL" / "operand IS NOT NULL" - the one unary condition
// in this grammar; every other kind compares two operands. Needed for
// an anti-join (e.g. "LOOKUPL(...) AS X, CONDITION(X.col IS NULL)" to
// find rows with no match on the left-joined side) - LOOKUP's own
// equality ON clause can only ever express "these match", never "there
// was no match".
export interface IsNullNode {
  kind: "isNull"
  operand: ConditionOperand
  negated: boolean
}

// "NOT EXISTS(<sub-query>)" - a correlated existence check. The
// sub-query is parsed the same way a WITH(...) CTE's body is (same
// FROM/LOOKUP*/SELECT/CONDITION grammar, terminated by its own ")"),
// with one real difference: a CTE body is deliberately isolated (its
// own fresh, empty alias scope - no outer correlation, matching real
// SQL), but this one is SEEDED with whatever aliases are already in
// scope where "NOT EXISTS(...)" appears, so its own CONDITION can
// reference the outer query's alias (e.g. "NOT EXISTS(FROM(TableAccess
// AS TA2), CONDITION(TA2.tableName = T.table_name))", correlating
// against the outer FROM's own "T"). codegen only ever needs this
// sub-query's FROM/LOOKUP/CONDITION - its own SELECT(...) is still
// required to parse (parseFromShapedChunk needs one), but is otherwise
// ignored and always rendered as "SELECT 1", standard practice for an
// existence check that doesn't care which columns matched.
export interface NotExistsNode {
  kind: "notExists"
  subquery: SelectChunkAst
}

export type ConditionNode = ComparisonNode | InNode | LikeNode | OrGroupNode | DynamicConditionNode | IsNullNode | NotExistsNode

export interface SortEntry {
  ref: ColumnRef
  direction: "asc" | "desc"
}

export type SortingArg = { kind: "static"; entries: SortEntry[] } | { kind: "variable"; name: string }

// A literal number, or a "{{name}}" variable resolved at generation
// time - either way, bound as a real param, never inlined as text.
export type LimitOffsetArg = { kind: "literal"; value: number } | { kind: "variable"; name: string }

// A leading "_" on the name itself is what makes a variable optional -
// same convention as every earlier version of this compiler, not a
// separate flag. VARIABLES(...) only ever exists to attach a default
// value to an optional name; it's never required for a chunk to use
// "{{name}}" at all (an undeclared name just behaves as if it had no
// default - required if no "_", optional-with-no-default if "_").
export interface VariableDeclaration {
  name: string
  default?: string | number
}

// WITH(name AS (<FROM-shaped sub-query>), ...) - a named, reusable
// sub-SELECT, exactly as real SQL's own CTEs work. Each body is parsed
// by the exact same parseFromShapedChunk as any top-level query (so it
// gets FROM/LOOKUP/SELECT/CONDITION/SORTING/LIMIT/OFFSET for free), just
// stopped at its own closing ")" instead of EOF. Referencing a CTE's
// name later (in the outer query's own FROM/LOOKUP, or another CTE
// declared after it) needs no special-casing anywhere - quoteIdent/
// quoteQualifiedIdent don't distinguish "a real table" from "a WITH
// name" and neither does Postgres once the WITH clause is textually
// prepended, so the only new code is parsing+generating the WITH
// clause itself.
export interface CteDeclaration {
  name: string
  // Usually a SELECT-shaped body (a plain, read-only CTE). A
  // CreateChunkAst or DeleteChunkAst body is a "data-modifying CTE" - a
  // genuine Postgres feature, not something this grammar had to invent:
  // "WITH(x AS (CREATE(...) ... RETURNING(...))) CREATE(...) FROM(x AS
  // alias) ..." lets a second statement read straight off the first
  // one's own affected/returned rows, in one atomic statement. The
  // DELETE-shaped case is what a manual cascade delete needs: compute
  // the rows to remove once (a plain SELECT-shaped CTE), delete the
  // DEPENDENT table's rows first (a DELETE-shaped CTE, RETURNING
  // nothing downstream needs to read, just needed to run before the
  // next statement), then the outer DELETE removes the rows the first
  // CTE identified - respecting a real FK's NO ACTION default, which
  // would otherwise reject deleting a still-referenced row.
  body: SelectChunkAst | CreateChunkAst | DeleteChunkAst
}

export interface SelectChunkAst {
  kind: "select"
  variables: Map<string, VariableDeclaration>
  ctes: CteDeclaration[]
  from: FromClause
  lookups: LookupClause[]
  select: SelectArg
  condition: ConditionNode[]
  sorting: SortingArg
  limit?: LimitOffsetArg
  offset?: LimitOffsetArg
}

// COLUMNS(columnNameLabel, dataTypeLabel) - a metadata query, not a data
// one: same FROM/LOOKUP alias declarations as a SELECT chunk, but asks
// Postgres's information_schema for each alias's real columns instead
// of querying its rows. The two args only rename the two output
// columns (they don't pick which information_schema fields come back -
// that's always column_name + data_type). No CONDITION/SORTING/LIMIT/
// OFFSET - filtering/sorting/paging a table's own column list has no
// meaning here.
export interface ColumnsChunkAst {
  kind: "columns"
  variables: Map<string, VariableDeclaration>
  from: FromClause
  lookups: LookupClause[]
  columnNameLabel: string
  dataTypeLabel: string
}

export interface CreateClause {
  table: string
  alias: string
}

export interface ValueAssignment {
  ref: ColumnRef
  value: ConditionOperand
}

export interface CreateChunkAst {
  kind: "create"
  variables: Map<string, VariableDeclaration>
  // A CREATE may itself be a WITH(...)'s own CTE body (a
  // data-modifying CTE, e.g. "WITH(x AS (CREATE(...) ... RETURNING(...)))
  // CREATE(...) FROM(x AS ...) ...") - this field is only ever non-empty
  // on the OUTER create of such a statement; a CTE's own body never
  // declares further WITH(...) of its own (parseWith doesn't recurse).
  ctes: CteDeclaration[]
  create: CreateClause
  // Optional fan-out source - absent means the original single-row
  // "INSERT ... VALUES (...)" shape, unchanged. Present means "INSERT
  // ... SELECT ... FROM ..." instead: each VALUES(...) entry becomes
  // one SELECT expression, evaluated once per row FROM (joined through
  // any LOOKUP*s below) produces (a VALUES entry can then reference any
  // of those aliases' own columns, not just {{variables}}/literals),
  // and CONDITION filters which of those rows actually get inserted.
  from?: FromClause
  // Only ever meaningful alongside "from" - same LOOKUP*/JOIN mechanism
  // SELECT already has, letting one generated row pull columns from
  // more than just the FROM source itself (e.g. a data-modifying CTE's
  // own RETURNING output, LOOKUP'd against a second real/catalog table).
  lookups: LookupClause[]
  values: ValueAssignment[]
  // Only ever meaningful alongside "from" - parseCreateChunk rejects it
  // otherwise, same reasoning DELETE's own CONDITION already documents.
  condition: ConditionNode[]
  returning?: SelectArg
}

export interface UpdateClause {
  table: string
  alias: string
}

export interface UpdateChunkAst {
  kind: "update"
  variables: Map<string, VariableDeclaration>
  update: UpdateClause
  values: ValueAssignment[]
  // Required, not optional - an UPDATE with no WHERE silently rewrites
  // every row in the table, almost never what a chunk author actually
  // means. CONDITION(...) must be present, same grammar CONDITION
  // already has everywhere else.
  condition: ConditionNode[]
}

export interface DeleteClause {
  table: string
  alias: string
}

export interface DeleteChunkAst {
  kind: "delete"
  variables: Map<string, VariableDeclaration>
  ctes: CteDeclaration[]
  delete: DeleteClause
  // USING(table AS alias) - zero or more extra tables/CTEs brought into
  // scope for CONDITION (and RETURNING) to reference, compiling to
  // Postgres's own "DELETE ... USING ... WHERE ...". This is how a
  // DELETE reaches an anti-join result (e.g. "rows with no match in
  // some other table/CTE") - DELETE has no LOOKUP/join clause of its
  // own, unlike SELECT; USING plus an ordinary CONDITION comparison is
  // the whole mechanism.
  using: FromClause[]
  // Required, not optional - same reasoning as UPDATE's: a DELETE with
  // no WHERE empties the whole table, almost never what a chunk author
  // actually means.
  condition: ConditionNode[]
  // RETURNING(...) - same entry grammar as SELECT(...) (alias.column,
  // alias.*, *, COUNT(...)), rendered the same alias-prefixed way a
  // top-level SELECT's own output is, so a DELETE's returned rows come
  // back shaped exactly like a GET's would.
  returning?: SelectArg
}

export type ChunkAst = SelectChunkAst | CreateChunkAst | UpdateChunkAst | DeleteChunkAst | ColumnsChunkAst

// LOOKUP(...) (INNER JOIN, the original/default), LOOKUPL(...) (LEFT
// JOIN), LOOKUPR(...) (RIGHT JOIN), LOOKUPF(...) (FULL JOIN) - same
// "anchorAlias.column = newTable.column AS alias" syntax for all four,
// only the join type differs. Checked via "keyword in
// JOIN_TYPE_BY_KEYWORD" in the main clause loop, so adding one here is
// the only change needed to recognize a new keyword there.
const JOIN_TYPE_BY_KEYWORD: Record<string, JoinType> = {
  LOOKUP: "INNER",
  LOOKUPL: "LEFT",
  LOOKUPR: "RIGHT",
  LOOKUPF: "FULL",
}

class ParserV2 {
  private tokens: Token[] = []
  private pos = 0
  // Set once, right after VARIABLES(...) is parsed at the very top of
  // parse() - only read by parseConditionTerm's own "NOT EXISTS(...)"
  // handling, which needs a variables map to hand to the nested
  // parseFromShapedChunk call but has no parameter for one (threading
  // "variables" through every CONDITION-parsing method's signature just
  // for this one case wasn't worth it). Each top-level parse() call
  // gets its own fresh ParserV2 instance, so this never leaks between
  // pipelines - the one exception is the static parseAdHoc* re-parses
  // (used to resolve a "{{name}}" SELECT/CONDITION/SORTING's own
  // resolved text), which construct their own ParserV2 directly and
  // never call parse() at all, so this stays at its default empty Map
  // there - a NOT EXISTS(...) nested inside a dynamically-resolved
  // "{{name}}" condition won't see the pipeline's own VARIABLES
  // defaults. Edge case, not worth the signature churn to fix.
  private currentVariables: Map<string, VariableDeclaration> = new Map()

  // A chunk is either a read (starts with FROM), a create (starts with
  // CREATE), an update (starts with UPDATE), or a delete (starts with
  // DELETE) - never mixed. Which keyword comes first picks the grammar.
  // An optional "VARIABLES(...)" block may come before any of those -
  // it only ever attaches default values to "_"-prefixed names, so it's
  // parsed once, up front, regardless of which kind of chunk follows.
  parse(source: string): ChunkAst {
    this.tokens = new TokenizerV2().tokenize(source)
    this.pos = 0

    let variables = new Map<string, VariableDeclaration>()
    if (this.peekIdentUpper() === "VARIABLES") {
      variables = this.parseVariablesArg()
      if (this.peek().type === "COMMA") {
        this.pos++
      }
    }
    this.currentVariables = variables

    // Optional "WITH(...)" block, same positioning as VARIABLES(...)
    // above - meaningful for a read (FROM-shaped) chunk or a DELETE
    // (via its own USING(...), see parseDeleteChunk); CREATE/UPDATE
    // reject it below, since neither has anywhere to reference a CTE
    // from.
    let ctes: CteDeclaration[] = []
    if (this.peekIdentUpper() === "WITH") {
      ctes = this.parseWith(variables)
      if (this.peek().type === "COMMA") {
        this.pos++
      }
    }

    const first = this.peekIdentUpper()
    if (first === "CREATE") {
      return this.parseCreateChunk(variables, ctes)
    }
    if (first === "UPDATE") {
      if (ctes.length > 0) {
        throw new Error(`Semantic error: WITH(...) can't be combined with UPDATE(...)`)
      }
      return this.parseUpdateChunk(variables)
    }
    if (first === "DELETE") {
      return this.parseDeleteChunk(variables, ctes)
    }
    const result = this.parseFromShapedChunk(variables)
    if (ctes.length === 0) {
      return result
    }
    if (result.kind !== "select") {
      throw new Error(`Semantic error: WITH(...) can't be combined with COLUMNS(...)`)
    }
    return { ...result, ctes }
  }

  // "WITH(name AS (<sub-query>), name2 AS (<sub-query>), ...)" - each
  // sub-query is parsed the same way any top-level read is, just
  // terminated by its own ")" instead of EOF (see parseFromShapedChunk's
  // own "terminator" parameter). Shares the same VARIABLES(...) pool as
  // the rest of the pipeline - there's no separate per-CTE VARIABLES.
  private parseWith(variables: Map<string, VariableDeclaration>): CteDeclaration[] {
    this.expectKeyword("WITH", "WITH")
    this.expect("LPAREN", "WITH")
    const ctes: CteDeclaration[] = []
    const names = new Set<string>()
    for (;;) {
      const name = this.consumeIdent("WITH")
      if (names.has(name)) {
        throw new Error(`Semantic error: WITH declares "${name}" more than once`)
      }
      names.add(name)
      this.expectKeyword("AS", "WITH")
      this.expect("LPAREN", "WITH")
      // A data-modifying CTE (CREATE(...) ... RETURNING(...)) is the
      // one other shape a CTE body can take, besides the usual
      // SELECT-shaped read - checked by peeking the very next keyword,
      // same way parse()'s own top-level dispatch picks CREATE/UPDATE/
      // DELETE/a read apart.
      // parseCreateChunk(..., "RPAREN") consumes its own closing paren
      // as part of reaching that terminator (its last step is
      // "this.expect(terminator, ...)", which advances);
      // parseFromShapedChunk(..., "RPAREN") instead only ever peeks at
      // its terminator without consuming it (its loop condition is
      // "while (peek() !== terminator)"), leaving it for the caller -
      // hence only the SELECT-shaped branch needs its own explicit
      // "expect(RPAREN)" afterward.
      let body: SelectChunkAst | CreateChunkAst | DeleteChunkAst
      if (this.peekIdentUpper() === "CREATE") {
        body = this.parseCreateChunk(variables, [], "RPAREN")
      } else if (this.peekIdentUpper() === "DELETE") {
        body = this.parseDeleteChunk(variables, [], "RPAREN")
      } else {
        const parsed = this.parseFromShapedChunk(variables, "RPAREN")
        if (parsed.kind !== "select") {
          throw new Error(`Semantic error: WITH's "${name}" must be a SELECT(...)-shaped, CREATE(...)-shaped, or DELETE(...)-shaped query, not COLUMNS(...)`)
        }
        body = parsed
        this.expect("RPAREN", "WITH")
      }
      ctes.push({ name, body })
      if (this.peek().type === "COMMA") {
        this.pos++
        continue
      }
      break
    }
    this.expect("RPAREN", "WITH")
    return ctes
  }

  // "VARIABLES(name, _name, _name = default, ...)" - a name with no
  // leading "_" is required (this is purely documentary for those - the
  // "_" convention itself already decides required vs optional, with or
  // without this block); a leading "_" makes it optional. Only an
  // optional name may carry a "= default" (a required value being
  // defaulted would defeat the point of requiring it).
  private parseVariablesArg(): Map<string, VariableDeclaration> {
    this.expectKeyword("VARIABLES", "chunk")
    this.expect("LPAREN", "VARIABLES")
    const declarations = new Map<string, VariableDeclaration>()
    for (;;) {
      const name = this.consumeIdent("VARIABLES")
      if (declarations.has(name)) {
        throw new Error(`Semantic error: VARIABLES declares "${name}" more than once`)
      }
      let defaultValue: string | number | undefined
      if (this.peek().type === "EQUALS") {
        this.pos++
        if (!name.startsWith("_")) {
          throw new Error(`Semantic error: VARIABLES: "${name}" has a default but isn't optional - only "_"-prefixed names may have one`)
        }
        const token = this.peek()
        if (token.type === "STRING" || token.type === "NUMBER") {
          defaultValue = token.value as string | number
          this.pos++
        } else {
          throw new Error(`Semantic error: VARIABLES: "${name}"'s default must be a string or number, got ${JSON.stringify(token)}`)
        }
      }
      declarations.set(name, { name, default: defaultValue })
      if (this.peek().type === "COMMA") {
        this.pos++
        continue
      }
      break
    }
    this.expect("RPAREN", "VARIABLES")
    return declarations
  }

  // "terminator" lets this same method parse a WITH(...)'s own
  // data-modifying CTE body (stops at its closing "RPAREN" instead of
  // EOF, consuming it as its own last step) - same mechanism
  // parseCreateChunk's own terminator already uses.
  private parseDeleteChunk(
    variables: Map<string, VariableDeclaration>,
    ctes: CteDeclaration[],
    terminator: TokenType = "EOF"
  ): DeleteChunkAst {
    this.expectKeyword("DELETE", "chunk")
    this.expect("LPAREN", "DELETE")
    const table = this.consumeIdent("DELETE")
    this.expectKeyword("AS", "DELETE")
    const alias = this.consumeIdent("DELETE")
    this.expect("RPAREN", "DELETE")
    const aliases = new Set([alias])

    if (this.peek().type === "COMMA") {
      this.pos++
    }

    // Zero or more USING(table AS alias) - brings an extra table/CTE
    // into scope for CONDITION/RETURNING to reference, same "table[.table]
    // AS alias" shape as FROM. Each one has to be declared (and its own
    // alias added) before CONDITION is parsed, same "declare before
    // reference" rule as everywhere else in this grammar.
    const using: FromClause[] = []
    while (this.peekIdentUpper() === "USING") {
      this.pos++
      const entry = this.parseFrom("USING")
      if (aliases.has(entry.alias)) {
        throw new Error(`Semantic error: chunk has more than one table aliased "${entry.alias}"`)
      }
      using.push(entry)
      aliases.add(entry.alias)
      if (this.peek().type === "COMMA") {
        this.pos++
      }
    }

    // Required - see DeleteChunkAst.condition's comment.
    this.expectKeyword("CONDITION", "chunk")
    const condition = this.parseConditionArg(aliases)

    if (this.peek().type === "COMMA") {
      this.pos++
    }

    let returning: SelectArg | undefined
    if (this.peekIdentUpper() === "RETURNING") {
      this.pos++
      returning = this.parseSelectArg(aliases, "RETURNING")
      if (this.peek().type === "COMMA") {
        this.pos++
      }
    }

    this.expect(terminator, "chunk")

    return { kind: "delete", variables, ctes, delete: { table, alias }, using, condition, returning }
  }

  // "terminator" lets this same method parse a WITH(...)'s own
  // data-modifying CTE body (stops at its closing "RPAREN" instead of
  // EOF), same reasoning as parseFromShapedChunk's own terminator.
  private parseCreateChunk(
    variables: Map<string, VariableDeclaration>,
    ctes: CteDeclaration[],
    terminator: TokenType = "EOF"
  ): CreateChunkAst {
    this.expectKeyword("CREATE", "chunk")
    this.expect("LPAREN", "CREATE")
    const table = this.consumeIdent("CREATE")
    this.expectKeyword("AS", "CREATE")
    const alias = this.consumeIdent("CREATE")
    this.expect("RPAREN", "CREATE")
    const aliases = new Set([alias])

    if (this.peek().type === "COMMA") {
      this.pos++
    }

    // Optional fan-out source - same "table[.table] AS alias" shape as
    // FROM everywhere else. Declared (and its alias added to scope)
    // before VALUES, so a value can read a per-row column off it.
    let from: FromClause | undefined
    const lookups: LookupClause[] = []
    if (this.peekIdentUpper() === "FROM") {
      this.pos++
      from = this.parseFrom()
      aliases.add(from.alias)
      if (this.peek().type === "COMMA") {
        this.pos++
      }
      // Zero or more LOOKUP*(...)s, same join mechanism as a plain read
      // query - lets one generated row pull columns from more than just
      // the FROM source itself.
      while (this.peekIdentUpper() !== undefined && this.peekIdentUpper()! in JOIN_TYPE_BY_KEYWORD) {
        const keyword = this.peekIdentUpper()!
        this.pos++
        const lookup = this.parseLookup(aliases, keyword, JOIN_TYPE_BY_KEYWORD[keyword])
        if (aliases.has(lookup.alias)) {
          throw new Error(`Semantic error: chunk has more than one table aliased "${lookup.alias}"`)
        }
        lookups.push(lookup)
        aliases.add(lookup.alias)
        if (this.peek().type === "COMMA") {
          this.pos++
        }
      }
    }

    const values = this.parseValuesArg(alias, "CREATE", aliases)

    if (this.peek().type === "COMMA") {
      this.pos++
    }

    let condition: ConditionNode[] = []
    if (this.peekIdentUpper() === "CONDITION") {
      if (!from) {
        throw new Error(`Semantic error: CREATE's CONDITION(...) only makes sense alongside FROM(...) - a single-row CREATE has nothing to filter`)
      }
      this.pos++
      condition = this.parseConditionArg(aliases)
      if (this.peek().type === "COMMA") {
        this.pos++
      }
    }

    let returning: SelectArg | undefined
    if (this.peekIdentUpper() === "RETURNING") {
      this.pos++
      // Real INSERT...RETURNING can only ever return the inserted
      // table's own columns, never the FROM/LOOKUP sources' - "aliases"
      // here is deliberately just [alias], not the wider scope VALUES/
      // CONDITION get.
      returning = this.parseSelectArg(new Set([alias]), "RETURNING")
      if (this.peek().type === "COMMA") {
        this.pos++
      }
    }

    this.expect(terminator, "chunk")

    return { kind: "create", variables, ctes, create: { table, alias }, from, lookups, values, condition, returning }
  }

  private parseUpdateChunk(variables: Map<string, VariableDeclaration>): UpdateChunkAst {
    this.expectKeyword("UPDATE", "chunk")
    this.expect("LPAREN", "UPDATE")
    const table = this.consumeIdent("UPDATE")
    this.expectKeyword("AS", "UPDATE")
    const alias = this.consumeIdent("UPDATE")
    this.expect("RPAREN", "UPDATE")

    if (this.peek().type === "COMMA") {
      this.pos++
    }

    const values = this.parseValuesArg(alias, "UPDATE", new Set([alias]))

    if (this.peek().type === "COMMA") {
      this.pos++
    }

    // Required - see UpdateChunkAst.condition's comment.
    this.expectKeyword("CONDITION", "chunk")
    const condition = this.parseConditionArg(new Set([alias]))

    if (this.peek().type === "COMMA") {
      this.pos++
    }
    this.expect("EOF", "chunk")

    return { kind: "update", variables, update: { table, alias }, values, condition }
  }

  // Shared by CREATE and UPDATE: "VALUES(alias.column = operand, ...)" -
  // every entry must reference the one alias CREATE/UPDATE declared.
  // "aliases" is the full scope a value may read from - just [alias]
  // for UPDATE (and for a plain single-row CREATE with no FROM), but
  // also includes CREATE's own FROM alias when a fan-out insert's
  // VALUES(...) needs to read a per-row column off it (e.g.
  // "TA.tableName = T.table_name"). The left side of every assignment
  // still always has to be the CREATE/UPDATE target's own "alias" -
  // only the right side (parseConditionOperand) sees the wider scope.
  private parseValuesArg(alias: string, label: string, aliases: Set<string>): ValueAssignment[] {
    this.expectKeyword("VALUES", label)
    this.expect("LPAREN", "VALUES")
    const values: ValueAssignment[] = []
    for (;;) {
      const ref = this.parseColumnRef("VALUES")
      if (ref.alias !== alias) {
        throw new Error(`Semantic error: VALUES references alias "${ref.alias}", but ${label} declared "${alias}"`)
      }
      this.expect("EQUALS", "VALUES")
      const value = this.parseConditionOperand("VALUES", aliases)
      values.push({ ref, value })
      if (this.peek().type === "COMMA") {
        this.pos++
        continue
      }
      break
    }
    this.expect("RPAREN", "VALUES")

    if (values.length === 0) {
      throw new Error(`Semantic error: VALUES(...) must not be empty`)
    }
    return values
  }

  // "terminator" lets this same method parse a WITH(...)'s own CTE body
  // (stops at its closing "RPAREN" instead of consuming to EOF) without
  // duplicating the whole FROM/LOOKUP/SELECT/CONDITION/SORTING/LIMIT/
  // OFFSET loop a second time. "seedAliases" starts the alias scope
  // already populated - empty (the default) for a CTE body, which is
  // deliberately isolated from the outer query same as real SQL;
  // non-empty for a "NOT EXISTS(...)" sub-query, which (unlike a CTE)
  // needs to correlate against whatever's already in scope where it
  // appears. "requireSelect" is false only for that same NOT EXISTS
  // case - its own SELECT(...)/COLUMNS(...) would be parsed and then
  // immediately thrown away anyway (generateExistsSubqueryBody always
  // emits "SELECT 1" regardless, standard practice for an existence
  // check), so forcing an author to write one just to satisfy this
  // shared parser would be pure boilerplate.
  private parseFromShapedChunk(
    variables: Map<string, VariableDeclaration>,
    terminator: TokenType = "EOF",
    seedAliases: Set<string> = new Set(),
    requireSelect: boolean = true
  ): SelectChunkAst | ColumnsChunkAst {
    let from: FromClause | undefined
    const lookups: LookupClause[] = []
    let select: SelectArg | undefined
    let columns: { columnNameLabel: string; dataTypeLabel: string } | undefined
    let condition: ConditionNode[] = []
    let sorting: SortingArg = { kind: "static", entries: [] }
    let limit: LimitOffsetArg | undefined
    let offset: LimitOffsetArg | undefined
    const aliases = new Set(seedAliases)

    while (this.peek().type !== terminator) {
      const keyword = this.consumeIdent("chunk").toUpperCase()

      if (keyword === "FROM") {
        if (from) {
          throw new Error(`Semantic error: chunk has more than one FROM(...)`)
        }
        from = this.parseFrom()
        aliases.add(from.alias)
      } else if (keyword in JOIN_TYPE_BY_KEYWORD) {
        const lookup = this.parseLookup(aliases, keyword, JOIN_TYPE_BY_KEYWORD[keyword])
        if (aliases.has(lookup.alias)) {
          throw new Error(`Semantic error: chunk has more than one table aliased "${lookup.alias}"`)
        }
        lookups.push(lookup)
        aliases.add(lookup.alias)
      } else if (keyword === "SELECT") {
        if (select) {
          throw new Error(`Semantic error: chunk has more than one SELECT(...)`)
        }
        select = this.parseSelectArg(aliases)
      } else if (keyword === "COLUMNS") {
        if (columns) {
          throw new Error(`Semantic error: chunk has more than one COLUMNS(...)`)
        }
        columns = this.parseColumnsArg()
      } else if (keyword === "CONDITION") {
        if (condition.length > 0) {
          throw new Error(`Semantic error: chunk has more than one CONDITION(...)`)
        }
        condition = this.parseConditionArg(aliases)
      } else if (keyword === "SORTING") {
        if (sorting.kind === "variable" || sorting.entries.length > 0) {
          throw new Error(`Semantic error: chunk has more than one SORTING(...)`)
        }
        sorting = this.parseSortingArg(aliases)
      } else if (keyword === "LIMIT") {
        if (limit) {
          throw new Error(`Semantic error: chunk has more than one LIMIT(...)`)
        }
        limit = this.parseLimitOffsetArg("LIMIT")
      } else if (keyword === "OFFSET") {
        if (offset) {
          throw new Error(`Semantic error: chunk has more than one OFFSET(...)`)
        }
        offset = this.parseLimitOffsetArg("OFFSET")
      } else {
        throw new Error(`Semantic error: chunk has an unknown clause "${keyword}"`)
      }

      if (this.peek().type === "COMMA") {
        this.pos++
      }
    }

    if (!from) {
      throw new Error(`Semantic error: chunk is missing FROM(...)`)
    }
    if (select && columns) {
      throw new Error(`Semantic error: chunk cannot have both SELECT(...) and COLUMNS(...)`)
    }
    if (!select && !columns && requireSelect) {
      throw new Error(`Semantic error: chunk is missing SELECT(...) or COLUMNS(...)`)
    }

    if (columns) {
      if (condition.length > 0 || sorting.kind === "variable" || sorting.entries.length > 0 || limit || offset) {
        throw new Error(`Semantic error: COLUMNS(...) chunk cannot use CONDITION/SORTING/LIMIT/OFFSET`)
      }
      return { kind: "columns", variables, from, lookups, columnNameLabel: columns.columnNameLabel, dataTypeLabel: columns.dataTypeLabel }
    }

    // Only reachable with no "select" when requireSelect was false (a
    // NOT EXISTS(...) body) - this placeholder is never actually read
    // (generateExistsSubqueryBody ignores chunk.select entirely), it
    // just satisfies SelectChunkAst's own non-optional "select" field.
    const resolvedSelect: SelectArg = select ?? { kind: "static", entries: [], distinct: false }
    return { kind: "select", variables, ctes: [], from, lookups, select: resolvedSelect, condition, sorting, limit, offset }
  }

  // "COLUMNS(columnNameLabel, dataTypeLabel)" - the two identifiers only
  // rename the result's own two output columns; they don't pick which
  // information_schema fields are fetched (always column_name +
  // data_type).
  private parseColumnsArg(): { columnNameLabel: string; dataTypeLabel: string } {
    this.expect("LPAREN", "COLUMNS")
    const columnNameLabel = this.consumeIdent("COLUMNS")
    this.expect("COMMA", "COLUMNS")
    const dataTypeLabel = this.consumeIdent("COLUMNS")
    this.expect("RPAREN", "COLUMNS")
    return { columnNameLabel, dataTypeLabel }
  }

  // "label" is just which keyword to name in this call's own error
  // messages - FROM(...) and DELETE's own USING(...) entries share this
  // exact same "table[.table] AS alias" shape.
  private parseFrom(label: string = "FROM"): FromClause {
    this.expect("LPAREN", label)
    let table = this.consumeIdent(label)
    // Optional one-level schema qualification (e.g.
    // "information_schema.tables") - the only identifier position in
    // this grammar that may be dotted; every other identifier (columns,
    // aliases, CREATE/UPDATE/DELETE/LOOKUP targets) still has to be a
    // single bare word. See quoteQualifiedIdent, the one place that
    // re-quotes each part separately rather than rejecting the dot
    // outright the way quoteIdent does.
    if (this.peek().type === "DOT") {
      this.pos++
      const tableInSchema = this.consumeIdent(label)
      table = `${table}.${tableInSchema}`
    }
    this.expectKeyword("AS", label)
    const alias = this.consumeIdent(label)
    this.expect("RPAREN", label)
    return { table, alias }
  }

  // LOOKUP(anchorAlias.column = newTable.column) AS alias - the left
  // side must already be declared; the right side is a fresh real
  // table name being joined in.
  private parseLookup(aliases: Set<string>, keyword: string, joinType: JoinType): LookupClause {
    this.expect("LPAREN", keyword)
    const anchor = this.parseColumnRef(keyword)
    if (!aliases.has(anchor.alias)) {
      throw new Error(`Semantic error: ${keyword} references alias "${anchor.alias}", which hasn't been declared yet`)
    }
    this.expect("EQUALS", keyword)
    let toTable = this.consumeIdent(keyword)
    this.expect("DOT", keyword)
    let toColumn = this.consumeIdent(keyword)
    // Same optional one-level schema qualification FROM's own table name
    // allows (see parseFrom/quoteQualifiedIdent) - "schema.table.column"
    // tokenizes as IDENT DOT IDENT DOT IDENT, indistinguishable from
    // "table.column" until this second DOT either is or isn't there. If
    // it is, what was just read as toColumn was actually the table's own
    // continuation.
    if (this.peek().type === "DOT") {
      toTable = `${toTable}.${toColumn}`
      this.pos++
      toColumn = this.consumeIdent(keyword)
    }
    this.expect("RPAREN", keyword)
    this.expectKeyword("AS", keyword)
    const alias = this.consumeIdent(keyword)
    return { anchor, toTable, toColumn, alias, joinType }
  }

  private parseColumnRef(label: string): ColumnRef {
    const alias = this.consumeIdent(label)
    this.expect("DOT", label)
    const column = this.consumeIdent(label)
    return { alias, column }
  }

  // Used only by CodeGeneration, to re-parse a "{{name}}" variable's
  // resolved text as a single "alias.column" - e.g. COUNT(DISTINCT
  // {{_uniqueField}})'s target, where the variable names a column, not
  // a value to bind.
  static parseAdHocColumnRef(source: string, aliases: Set<string>, label: string): ColumnRef {
    const parser = new ParserV2()
    parser.tokens = new TokenizerV2().tokenize(source)
    parser.pos = 0
    const ref = parser.parseColumnRef(label)
    if (!aliases.has(ref.alias)) {
      throw new Error(`Semantic error: ${label} references unknown alias "${ref.alias}"`)
    }
    if (parser.peek().type !== "EOF") {
      throw new Error(`Semantic error: ${label}: unexpected trailing content after the column reference`)
    }
    return ref
  }

  // "SELECT(DISTINCT ...)" - the "DISTINCT" keyword, if present, always
  // comes first, before either a literal entry list or a "{{name}}"
  // variable - it applies to the SELECT as a whole, not to any one
  // entry.
  // "label" names the call in its own error messages - SELECT(...) and
  // DELETE's own RETURNING(...) share this exact same entry grammar
  // (alias.column, alias.*, *, COUNT(...), DISTINCT, a "{{name}}"
  // variable).
  private parseSelectArg(aliases: Set<string>, label: string = "SELECT"): SelectArg {
    this.expect("LPAREN", label)
    let distinct = false
    if (this.peekIdentUpper() === "DISTINCT") {
      this.pos++
      distinct = true
    }
    if (this.peek().type === "VARIABLE") {
      const name = this.peek().value as string
      this.pos++
      this.expect("RPAREN", label)
      return { kind: "variable", name, distinct }
    }
    const entries = this.parseSelectEntries(label, aliases)
    this.expect("RPAREN", label)
    return { kind: "static", entries, distinct }
  }

  // Shared between a literal SELECT(...) and a "{{name}}" variable's
  // resolved text - same grammar either way. "*" alone means "every
  // column, unrestricted"; "alias.*" means every column for just that
  // one table; "alias.column [AS output]" is a single named column;
  // "COUNT(*) [AS output]" is the row count (not tied to any alias).
  private parseSelectEntries(label: string, aliases: Set<string>): SelectEntry[] {
    const entries: SelectEntry[] = []
    for (;;) {
      if (this.peek().type === "STAR") {
        this.pos++
        entries.push({ kind: "wildcard" })
      } else if (this.peekIdentUpper() === "COUNT" && this.tokens[this.pos + 1]?.type === "LPAREN") {
        this.pos++
        this.expect("LPAREN", label)
        if (this.peekIdentUpper() === "DISTINCT") {
          this.pos++
          let target: CountDistinctTarget
          if (this.peek().type === "VARIABLE") {
            target = { kind: "variable", name: this.peek().value as string }
            this.pos++
          } else {
            const ref = this.parseColumnRef(label)
            if (!aliases.has(ref.alias)) {
              throw new Error(`Semantic error: ${label} references unknown alias "${ref.alias}"`)
            }
            target = { kind: "column", ref }
          }
          this.expect("RPAREN", label)
          let output = "count"
          if (this.peekIdentUpper() === "AS") {
            this.pos++
            output = this.consumeIdent(label)
          }
          entries.push({ kind: "countDistinct", target, output })
        } else {
          this.expect("STAR", label)
          this.expect("RPAREN", label)
          let output = "count"
          if (this.peekIdentUpper() === "AS") {
            this.pos++
            output = this.consumeIdent(label)
          }
          entries.push({ kind: "count", output })
        }
      } else {
        const alias = this.consumeIdent(label)
        if (!aliases.has(alias)) {
          throw new Error(`Semantic error: ${label} references unknown alias "${alias}"`)
        }
        this.expect("DOT", label)
        if (this.peek().type === "STAR") {
          this.pos++
          entries.push({ kind: "aliasWildcard", alias })
        } else {
          const column = this.consumeIdent(label)
          let output = column
          if (this.peekIdentUpper() === "AS") {
            this.pos++
            output = this.consumeIdent(label)
          }
          entries.push({ kind: "column", ref: { alias, column }, output })
        }
      }
      if (this.peek().type === "COMMA") {
        this.pos++
        continue
      }
      break
    }
    return entries
  }

  // Used only by CodeGeneration, to re-parse a "{{name}}" SELECT
  // variable's resolved text with the same grammar as a literal
  // SELECT(...), seeded with the aliases in scope where it appeared.
  static parseAdHocSelect(source: string, aliases: Set<string>, label: string): SelectEntry[] {
    const parser = new ParserV2()
    parser.tokens = new TokenizerV2().tokenize(source)
    parser.pos = 0
    const entries = parser.parseSelectEntries(label, aliases)
    if (parser.peek().type !== "EOF") {
      throw new Error(`Semantic error: ${label}: unexpected trailing content after the select list`)
    }
    return entries
  }

  private parseConditionArg(aliases: Set<string>): ConditionNode[] {
    this.expect("LPAREN", "CONDITION")
    const terms = this.parseConditionTerms("CONDITION", aliases)
    this.expect("RPAREN", "CONDITION")
    return terms
  }

  // AND-only at this level: term (AND term)* - a parenthesized OR-group
  // is still just one "term" here (see parseOrGroup/OrGroupNode).
  private parseConditionTerms(label: string, aliases: Set<string>): ConditionNode[] {
    const terms = [this.parseConditionTerm(label, aliases)]
    while (this.peekIdentUpper() === "AND") {
      this.pos++
      terms.push(this.parseConditionTerm(label, aliases))
    }
    return terms
  }

  // "(term OR term OR ...)" - see OrGroupNode's comment.
  private parseOrGroup(label: string, aliases: Set<string>): OrGroupNode {
    this.expect("LPAREN", label)
    const terms = [this.parseConditionTerm(label, aliases)]
    while (this.peekIdentUpper() === "OR") {
      this.pos++
      terms.push(this.parseConditionTerm(label, aliases))
    }
    this.expect("RPAREN", label)
    return { kind: "orGroup", terms }
  }

  // A leading "(" is always a parenthesized OR-group. Otherwise, a bare
  // "{{name}}" not immediately followed by "=", "IN", "LIKE", or "IS" is
  // a whole dynamic term; anything else is the left operand of a
  // comparison (or of "IS [NOT] NULL" - the one unary one).
  private parseConditionTerm(label: string, aliases: Set<string>): ConditionNode {
    if (this.peek().type === "LPAREN") {
      return this.parseOrGroup(label, aliases)
    }
    if (this.peekIdentUpper() === "NOT" && this.peekIdentUpperAt(1) === "EXISTS") {
      this.pos += 2
      this.expect("LPAREN", label)
      // Seeded with the CURRENT alias scope (unlike a WITH(...) CTE
      // body, which deliberately starts empty - see parseWith) so this
      // sub-query's own CONDITION can correlate against whatever's
      // already in scope out here (e.g. the outer FROM's own alias).
      const subquery = this.parseFromShapedChunk(this.currentVariables, "RPAREN", aliases, false)
      this.expect("RPAREN", label)
      if (subquery.kind !== "select") {
        throw new Error(`Semantic error: NOT EXISTS(...) must be a SELECT(...)-shaped query, not COLUMNS(...)`)
      }
      return { kind: "notExists", subquery }
    }
    const next = this.tokens[this.pos + 1]
    const nextIsOperator =
      next?.type === "EQUALS" ||
      next?.type === "NOT_EQUALS" ||
      (next?.type === "IDENT" && ["IN", "LIKE", "IS"].includes((next.value as string).toUpperCase()))
    if (this.peek().type === "VARIABLE" && !nextIsOperator) {
      const name = this.peek().value as string
      this.pos++
      return { kind: "dynamic", name, aliases: new Set(aliases) }
    }
    const left = this.parseConditionOperand(label, aliases)
    if (this.peekIdentUpper() === "IN") {
      this.pos++
      const right = this.parseConditionOperand(label, aliases)
      return { kind: "in", left, right }
    }
    if (this.peekIdentUpper() === "LIKE") {
      this.pos++
      const right = this.parseConditionOperand(label, aliases)
      return { kind: "like", left, right }
    }
    if (this.peekIdentUpper() === "IS") {
      this.pos++
      let negated = false
      if (this.peekIdentUpper() === "NOT") {
        this.pos++
        negated = true
      }
      this.expectKeyword("NULL", label)
      return { kind: "isNull", operand: left, negated }
    }
    if (this.peek().type === "NOT_EQUALS") {
      this.pos++
      const right = this.parseConditionOperand(label, aliases)
      return { kind: "comparison", left, right, operator: "<>" }
    }
    this.expect("EQUALS", label)
    const right = this.parseConditionOperand(label, aliases)
    return { kind: "comparison", left, right, operator: "=" }
  }

  private parseConditionOperand(label: string, aliases: Set<string>): ConditionOperand {
    if (this.peek().type === "VARIABLE") {
      const name = this.peek().value as string
      this.pos++
      return { kind: "variable", name }
    }
    if (this.peek().type === "STRING") {
      const value = this.peek().value as string
      this.pos++
      return { kind: "literal", value }
    }
    // TRUE/FALSE and the two zero-arg generator functions all have to
    // be checked before falling through to parseColumnRef below, since
    // they're otherwise indistinguishable from a bare identifier at
    // this point - what disambiguates each is what comes right after:
    // a real column ref always continues with "DOT column", a
    // generator function always continues with "LPAREN RPAREN".
    if (this.peek().type === "IDENT") {
      const word = (this.peek().value as string).toUpperCase()
      if (word === "TRUE" || word === "FALSE") {
        this.pos++
        return { kind: "boolean", value: word === "TRUE" }
      }
      if (word === "UUID" || word === "NOW") {
        const opensCall = this.tokens[this.pos + 1]?.type === "LPAREN" && this.tokens[this.pos + 2]?.type === "RPAREN"
        if (opensCall) {
          this.pos += 3
          return word === "UUID" ? { kind: "generatedUuid" } : { kind: "currentTimestamp" }
        }
      }
    }
    const ref = this.parseColumnRef(label)
    if (!aliases.has(ref.alias)) {
      throw new Error(`Semantic error: ${label} references unknown alias "${ref.alias}"`)
    }
    return { kind: "column", ref }
  }

  // Used only by CodeGeneration, to re-parse a dynamic condition term's
  // resolved text with the same grammar as a literal CONDITION(...),
  // seeded with the aliases captured where "{{name}}" appeared.
  static parseAdHocCondition(source: string, aliases: Set<string>, label: string): ConditionNode[] {
    const parser = new ParserV2()
    parser.tokens = new TokenizerV2().tokenize(source)
    parser.pos = 0
    const terms = parser.parseConditionTerms(label, aliases)
    if (parser.peek().type !== "EOF") {
      throw new Error(`Semantic error: ${label}: unexpected trailing content after the condition`)
    }
    return terms
  }

  private parseSortingArg(aliases: Set<string>): SortingArg {
    this.expect("LPAREN", "SORTING")
    if (this.peek().type === "VARIABLE") {
      const name = this.peek().value as string
      this.pos++
      this.expect("RPAREN", "SORTING")
      return { kind: "variable", name }
    }
    const entries = this.parseSortEntries("SORTING", aliases)
    this.expect("RPAREN", "SORTING")
    return { kind: "static", entries }
  }

  // Shared between a literal SORTING(...) and a "{{name}}" variable's
  // resolved text. "alias.column[:direction]" - direction is optional,
  // defaulting to ASC.
  private parseSortEntries(label: string, aliases: Set<string>): SortEntry[] {
    const entries: SortEntry[] = []
    for (;;) {
      const ref = this.parseColumnRef(label)
      if (!aliases.has(ref.alias)) {
        throw new Error(`Semantic error: ${label} references unknown alias "${ref.alias}"`)
      }
      let direction: "asc" | "desc" = "asc"
      if (this.peek().type === "COLON") {
        this.pos++
        const raw = this.consumeIdent(label).toLowerCase()
        if (raw !== "asc" && raw !== "desc") {
          throw new Error(`Semantic error: ${label}: unknown sort direction "${raw}" (expected ASC or DESC)`)
        }
        direction = raw
      }
      entries.push({ ref, direction })
      if (this.peek().type === "COMMA") {
        this.pos++
        continue
      }
      break
    }
    return entries
  }

  // Used only by CodeGeneration, to re-parse a "{{name}}" SORTING
  // variable's resolved text with the same grammar as a literal
  // SORTING(...), seeded with the aliases in scope where it appeared.
  static parseAdHocSorting(source: string, aliases: Set<string>, label: string): SortEntry[] {
    const parser = new ParserV2()
    parser.tokens = new TokenizerV2().tokenize(source)
    parser.pos = 0
    const entries = parser.parseSortEntries(label, aliases)
    if (parser.peek().type !== "EOF") {
      throw new Error(`Semantic error: ${label}: unexpected trailing content after the sort list`)
    }
    return entries
  }

  // A literal number, or a "{{name}}" variable - resolved and bound as
  // a real param either way, not inlined as SQL text.
  private parseLimitOffsetArg(label: string): LimitOffsetArg {
    this.expect("LPAREN", label)
    let arg: LimitOffsetArg
    if (this.peek().type === "VARIABLE") {
      arg = { kind: "variable", name: this.peek().value as string }
      this.pos++
    } else if (this.peek().type === "NUMBER") {
      arg = { kind: "literal", value: this.peek().value as number }
      this.pos++
    } else {
      throw new Error(`Semantic error: ${label}: expected a number or {{variable}}, got ${JSON.stringify(this.peek())}`)
    }
    this.expect("RPAREN", label)
    return arg
  }

  private peek(): Token {
    return this.tokens[this.pos]
  }

  private peekIdentUpper(): string | undefined {
    const token = this.peek()
    return token.type === "IDENT" ? (token.value as string).toUpperCase() : undefined
  }

  // Same as peekIdentUpper, but at an offset - needed for a two-word
  // keyword like "NOT EXISTS" (no single token for it), where the
  // second word has to be checked without consuming the first.
  private peekIdentUpperAt(offset: number): string | undefined {
    const token = this.tokens[this.pos + offset]
    return token?.type === "IDENT" ? (token.value as string).toUpperCase() : undefined
  }

  private expect(type: TokenType, label: string): void {
    if (this.peek().type !== type) {
      throw new Error(`Semantic error: ${label}: expected ${type}, got ${JSON.stringify(this.peek())}`)
    }
    this.pos++
  }

  private expectKeyword(keyword: string, label: string): void {
    const token = this.peek()
    if (token.type !== "IDENT" || (token.value as string).toUpperCase() !== keyword) {
      throw new Error(`Semantic error: ${label}: expected "${keyword}", got ${JSON.stringify(token)}`)
    }
    this.pos++
  }

  private consumeIdent(label: string): string {
    const token = this.peek()
    if (token.type !== "IDENT") {
      throw new Error(`Semantic error: ${label}: expected an identifier, got ${JSON.stringify(token)}`)
    }
    this.pos++
    return token.value as string
  }
}

// ---------------------------------------------------------------------
// 3. CODE GENERATION

class CodeGenerationV2 {
  // One AST in, one or more compiled queries out - almost every chunk
  // kind produces exactly one, but COLUMNS(...) is a fan-out by nature
  // (one information_schema query per alias the chunk declared), so the
  // return type is always an array to keep CompilerV2.compile() from
  // needing to special-case it.
  generate(chunk: ChunkAst, systemContext: Record<string, unknown>, schema?: AliasSchema): { sql: string; params: unknown[] }[] {
    if (chunk.kind === "create") {
      return [this.generateCreate(chunk, systemContext, schema)]
    }
    if (chunk.kind === "update") {
      return [this.generateUpdate(chunk, systemContext)]
    }
    if (chunk.kind === "delete") {
      return [this.generateDelete(chunk, systemContext, schema)]
    }
    if (chunk.kind === "columns") {
      return this.generateColumns(chunk)
    }
    return [this.generateSelect(chunk, systemContext, schema)]
  }

  private generateSelect(chunk: SelectChunkAst, systemContext: Record<string, unknown>, schema?: AliasSchema): { sql: string; params: unknown[] } {
    const params: unknown[] = []
    const body = this.generateSelectBody(chunk, systemContext, schema, params, false)
    if (chunk.ctes.length === 0) {
      return { sql: body, params }
    }
    // Every CTE shares this same "params" array (mutated in place by
    // each generateSelectBody call) so every "$N" placeholder across
    // the WHOLE compiled statement - CTEs and the outer query alike -
    // stays correctly numbered, regardless of which part of the SQL
    // text a given placeholder ends up in.
    const cteSql = chunk.ctes.map((cte) => this.generateCteSql(cte, systemContext, schema, params)).join(", ")
    return { sql: `WITH ${cteSql} ${body}`, params }
  }

  // "isCte" turns off the alias-prefixed "AS \"alias.column\"" output
  // labeling (see renderSelectEntries/expandWildcardAlias) for a CTE's
  // own SELECT - that convention exists so a TOP-LEVEL query's result
  // rows come back keyed "alias.column" for the client, but a CTE's
  // result is only ever read by the rest of the SAME compiled
  // statement, never serialized out - and since this grammar has no way
  // to write a column reference containing a literal "." (parseColumnRef
  // only ever reads "alias DOT column", never a dotted identifier as one
  // token), an alias-prefixed CTE output column could never be
  // referenced by anything downstream anyway. A bare label does mean a
  // CTE selecting two joined aliases' same-named column needs an
  // explicit "AS" to disambiguate - the author's job, same as plain SQL,
  // not something worth forcing a prefix on every CTE column to guard
  // against.
  private generateSelectBody(chunk: SelectChunkAst, systemContext: Record<string, unknown>, schema: AliasSchema | undefined, params: unknown[], isCte: boolean): string {
    const aliasOrder = [chunk.from.alias, ...chunk.lookups.map((lookup) => lookup.alias)]
    const aliases = new Set(aliasOrder)
    const variables = chunk.variables

    const selectEntries = this.resolveSelect(chunk.select, aliases, variables, systemContext)
    const distinctKeyword = chunk.select.distinct ? "DISTINCT " : ""
    let sql = `SELECT ${distinctKeyword}${this.renderSelectEntries(selectEntries, aliasOrder, aliases, variables, systemContext, schema, isCte)} FROM ${this.quoteQualifiedIdent(chunk.from.table)} AS ${this.quoteIdent(chunk.from.alias)}`

    for (const lookup of chunk.lookups) {
      sql += ` ${lookup.joinType} JOIN ${this.quoteQualifiedIdent(lookup.toTable)} AS ${this.quoteIdent(lookup.alias)} ON ${this.quoteIdent(lookup.anchor.alias)}.${this.quoteIdent(lookup.anchor.column)} = ${this.quoteIdent(lookup.alias)}.${this.quoteIdent(lookup.toColumn)}`
    }

    const conditionSql = chunk.condition
      .map((term) => this.generateConditionTerm(term, variables, systemContext, params))
      .filter((text): text is string => typeof text === "string")
    if (conditionSql.length > 0) {
      sql += ` WHERE ${conditionSql.join(" AND ")}`
    }

    const sortEntries = this.resolveSorting(chunk.sorting, aliases, variables, systemContext)
    if (sortEntries.length > 0) {
      sql += ` ORDER BY ${sortEntries.map((entry) => `${this.quoteIdent(entry.ref.alias)}.${this.quoteIdent(entry.ref.column)} ${entry.direction.toUpperCase()}`).join(", ")}`
    }

    if (chunk.limit) {
      sql += ` LIMIT ${this.generateLimitOffsetOperand(chunk.limit, variables, systemContext, params)}`
    }
    if (chunk.offset) {
      sql += ` OFFSET ${this.generateLimitOffsetOperand(chunk.offset, variables, systemContext, params)}`
    }

    return sql
  }

  private generateCreate(chunk: CreateChunkAst, systemContext: Record<string, unknown>, schema?: AliasSchema): { sql: string; params: unknown[] } {
    const params: unknown[] = []
    const body = this.generateCreateBody(chunk, systemContext, schema, params, false)
    if (chunk.ctes.length === 0) {
      return { sql: body, params }
    }
    const cteSql = chunk.ctes.map((cte) => this.generateCteSql(cte, systemContext, schema, params)).join(", ")
    return { sql: `WITH ${cteSql} ${body}`, params }
  }

  // "isCte" controls RETURNING's own output labeling exactly the way
  // generateSelectBody's own "isCte" controls SELECT's - bare column
  // names for a data-modifying CTE's own RETURNING (so the rest of the
  // statement can reference e.g. "NTA.id" normally), alias-prefixed
  // "alias.column" for a real top-level result.
  private generateCreateBody(chunk: CreateChunkAst, systemContext: Record<string, unknown>, schema: AliasSchema | undefined, params: unknown[], isCte: boolean): string {
    const columns = chunk.values.map((assignment) => this.quoteIdent(assignment.ref.column))

    let sql: string
    if (chunk.from) {
      // Fan-out: one SELECT expression per VALUES(...) entry, evaluated
      // once per row the FROM source (joined through any LOOKUP*s below)
      // produces - "INSERT ... SELECT ... FROM ..." instead of "INSERT
      // ... VALUES (...)". A value here can be a {{variable}} (same for
      // every row), a literal/boolean/generator function, or a column
      // off any of those aliases (a genuine per-row value) -
      // generateConditionOperand already handles all of these the same
      // way VALUES/CONDITION do everywhere else.
      const exprs = chunk.values.map((assignment) => this.generateConditionOperand(assignment.value, chunk.variables, systemContext, params))
      sql = `INSERT INTO ${this.quoteIdent(chunk.create.table)} AS ${this.quoteIdent(chunk.create.alias)} (${columns.join(", ")}) SELECT ${exprs.join(", ")} FROM ${this.quoteQualifiedIdent(chunk.from.table)} AS ${this.quoteIdent(chunk.from.alias)}`
      for (const lookup of chunk.lookups) {
        sql += ` ${lookup.joinType} JOIN ${this.quoteQualifiedIdent(lookup.toTable)} AS ${this.quoteIdent(lookup.alias)} ON ${this.quoteIdent(lookup.anchor.alias)}.${this.quoteIdent(lookup.anchor.column)} = ${this.quoteIdent(lookup.alias)}.${this.quoteIdent(lookup.toColumn)}`
      }
      const conditionSql = chunk.condition
        .map((term) => this.generateConditionTerm(term, chunk.variables, systemContext, params))
        .filter((text): text is string => typeof text === "string")
      if (conditionSql.length > 0) {
        sql += ` WHERE ${conditionSql.join(" AND ")}`
      }
    } else {
      const placeholders = chunk.values.map((assignment) => this.generateConditionOperand(assignment.value, chunk.variables, systemContext, params))
      sql = `INSERT INTO ${this.quoteIdent(chunk.create.table)} AS ${this.quoteIdent(chunk.create.alias)} (${columns.join(", ")}) VALUES (${placeholders.join(", ")})`
    }

    if (chunk.returning) {
      const aliasOrder = [chunk.create.alias]
      const aliases = new Set(aliasOrder)
      const returningEntries = this.resolveSelect(chunk.returning, aliases, chunk.variables, systemContext)
      sql += ` RETURNING ${this.renderSelectEntries(returningEntries, aliasOrder, aliases, chunk.variables, systemContext, schema, isCte)}`
    }

    return sql
  }

  // Shared by generateSelect/generateCreate/generateDelete - each CTE's
  // own body is either SELECT-shaped or (only ever as a WITH(...)'s own
  // entry, never nested further) CREATE-shaped, see CteDeclaration's own
  // comment.
  private generateCteSql(cte: CteDeclaration, systemContext: Record<string, unknown>, schema: AliasSchema | undefined, params: unknown[]): string {
    const body =
      cte.body.kind === "create"
        ? this.generateCreateBody(cte.body, systemContext, schema, params, true)
        : cte.body.kind === "delete"
          ? this.generateDeleteBody(cte.body, systemContext, schema, params, true)
          : this.generateSelectBody(cte.body, systemContext, schema, params, true)
    return `${this.quoteIdent(cte.name)} AS (${body})`
  }

  private generateUpdate(chunk: UpdateChunkAst, systemContext: Record<string, unknown>): { sql: string; params: unknown[] } {
    const params: unknown[] = []
    // A partial UPDATE(...) request only sends the fields actually
    // changing - a field left out resolves its optional "{{_field}}" to
    // "no value, no default," which means "leave this column alone,"
    // not "set it to NULL." So (unlike CREATE, where every declared
    // VALUES(...) entry always applies) an assignment whose value is an
    // absent optional variable is dropped from SET entirely, the same
    // "missing = not part of the query" rule generateConditionTerm
    // already applies to CONDITION's own dynamic terms. A "column"/
    // "literal" operand (a chunk author's own fixed value, not
    // caller-supplied) always applies, same as a required "{{name}}".
    const setSql = chunk.values
      .filter((assignment) => {
        if (assignment.value.kind !== "variable") {
          return true
        }
        return typeof this.resolveVariable(assignment.value.name, chunk.variables, systemContext) !== "undefined"
      })
      .map((assignment) => `${this.quoteIdent(assignment.ref.column)} = ${this.generateConditionOperand(assignment.value, chunk.variables, systemContext, params)}`)
      .join(", ")
    if (setSql.length === 0) {
      throw new Error(`CodeGeneration: UPDATE's VALUES(...) resolved to nothing - refusing to run a no-op UPDATE`)
    }
    const conditionSql = chunk.condition
      .map((term) => this.generateConditionTerm(term, chunk.variables, systemContext, params))
      .filter((text): text is string => typeof text === "string")
    // CONDITION(...) is required at parse time (see UpdateChunkAst's
    // comment), but an optional dynamic term inside it can still drop
    // out entirely at request time. If every term did, this would
    // otherwise become an unconditional UPDATE - refuse instead.
    if (conditionSql.length === 0) {
      throw new Error(`CodeGeneration: UPDATE's CONDITION(...) resolved to nothing - refusing to run an unconditional UPDATE`)
    }
    const sql = `UPDATE ${this.quoteIdent(chunk.update.table)} AS ${this.quoteIdent(chunk.update.alias)} SET ${setSql} WHERE ${conditionSql.join(" AND ")}`
    return { sql, params }
  }

  private generateDelete(chunk: DeleteChunkAst, systemContext: Record<string, unknown>, schema?: AliasSchema): { sql: string; params: unknown[] } {
    const params: unknown[] = []
    const body = this.generateDeleteBody(chunk, systemContext, schema, params, false)
    if (chunk.ctes.length === 0) {
      return { sql: body, params }
    }
    const cteSql = chunk.ctes.map((cte) => this.generateCteSql(cte, systemContext, schema, params)).join(", ")
    return { sql: `WITH ${cteSql} ${body}`, params }
  }

  // "isCte" controls RETURNING's own output labeling, same as
  // generateSelectBody/generateCreateBody's own "isCte" - bare column
  // names for a cascade-delete CTE's own RETURNING, alias-prefixed
  // "alias.column" for a real top-level result.
  private generateDeleteBody(chunk: DeleteChunkAst, systemContext: Record<string, unknown>, schema: AliasSchema | undefined, params: unknown[], isCte: boolean): string {
    const aliasOrder = [chunk.delete.alias, ...chunk.using.map((entry) => entry.alias)]
    const aliases = new Set(aliasOrder)

    const conditionSql = chunk.condition
      .map((term) => this.generateConditionTerm(term, chunk.variables, systemContext, params))
      .filter((text): text is string => typeof text === "string")
    // Same reasoning as UPDATE's guard above - refuse rather than run
    // an unconditional DELETE.
    if (conditionSql.length === 0) {
      throw new Error(`CodeGeneration: DELETE's CONDITION(...) resolved to nothing - refusing to run an unconditional DELETE`)
    }

    let sql = `DELETE FROM ${this.quoteIdent(chunk.delete.table)} AS ${this.quoteIdent(chunk.delete.alias)}`
    if (chunk.using.length > 0) {
      const usingSql = chunk.using
        .map((entry) => `${this.quoteQualifiedIdent(entry.table)} AS ${this.quoteIdent(entry.alias)}`)
        .join(", ")
      sql += ` USING ${usingSql}`
    }
    sql += ` WHERE ${conditionSql.join(" AND ")}`

    if (chunk.returning) {
      const returningEntries = this.resolveSelect(chunk.returning, aliases, chunk.variables, systemContext)
      sql += ` RETURNING ${this.renderSelectEntries(returningEntries, aliasOrder, aliases, chunk.variables, systemContext, schema, isCte)}`
    }

    return sql
  }

  // One query per alias the chunk declared (FROM first, then each
  // LOOKUP in order) - real table name bound as a parameter, same
  // "never inline a dynamic value into the SQL text" rule as everywhere
  // else in this generator, even though it only ever comes from the
  // chunk's own trusted FROM/LOOKUP declarations. The two label
  // arguments only rename the output columns.
  private generateColumns(chunk: ColumnsChunkAst): { sql: string; params: unknown[] }[] {
    const aliasTables = [
      { table: chunk.from.table },
      ...chunk.lookups.map((lookup) => ({ table: lookup.toTable })),
    ]
    const nameLabel = this.quoteIdent(chunk.columnNameLabel)
    const typeLabel = this.quoteIdent(chunk.dataTypeLabel)
    return aliasTables.map(({ table }) => ({
      sql: `SELECT column_name AS ${nameLabel}, data_type AS ${typeLabel} FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`,
      params: [table],
    }))
  }

  // Central place every "{{name}}" resolution goes through: the
  // request's own value always wins; missing falls back to a declared
  // default (VARIABLES(...)); missing with no default is only ever OK
  // for an optional ("_"-prefixed) name, and even then only because the
  // caller of this method (not this method itself) knows what "absent"
  // means in its own spot - a dropped CONDITION term, a bound SQL NULL,
  // an omitted ORDER BY/LIMIT/OFFSET, or (for SELECT/SORTING's own
  // whole-argument variable) an error, since there's no sensible
  // "nothing" to select or sort by. A required (no "_") name missing
  // here is always a hard error - "missing" and "no restriction" must
  // never look the same.
  //
  // The leading "_" is stripped for the systemContext lookup itself -
  // it's an internal signal to the compiler that this name is optional,
  // not something a caller should ever have to type. "{{_limit}}" reads
  // its value from systemContext.limit, not systemContext._limit.
  private resolveVariable(name: string, variables: Map<string, VariableDeclaration>, systemContext: Record<string, unknown>): unknown {
    const isOptional = name.startsWith("_")
    const key = isOptional ? name.slice(1) : name
    const raw = systemContext[key]
    if (typeof raw !== "undefined") {
      return raw
    }
    const declared = variables.get(name)
    if (declared && typeof declared.default !== "undefined") {
      return declared.default
    }
    if (isOptional) {
      return undefined
    }
    throw new Error(`CodeGeneration: variable "{{${name}}}" is required but was not provided`)
  }

  private resolveSorting(
    sorting: SortingArg,
    aliases: Set<string>,
    variables: Map<string, VariableDeclaration>,
    systemContext: Record<string, unknown>
  ): SortEntry[] {
    if (sorting.kind === "static") {
      return sorting.entries
    }
    const raw = this.resolveVariable(sorting.name, variables, systemContext)
    if (typeof raw === "undefined") {
      // Optional, no default, not sent - no sensible sort to fall back
      // to other than "don't sort" (no ORDER BY at all).
      return []
    }
    if (typeof raw !== "string") {
      throw new Error(`CodeGeneration: variable "{{${sorting.name}}}" must be a string`)
    }
    return ParserV2.parseAdHocSorting(raw, aliases, `SORTING ({{${sorting.name}}})`)
  }

  private generateLimitOffsetOperand(
    arg: LimitOffsetArg,
    variables: Map<string, VariableDeclaration>,
    systemContext: Record<string, unknown>,
    params: unknown[]
  ): string {
    if (arg.kind === "literal") {
      params.push(arg.value)
      return `$${params.length}`
    }
    const raw = this.resolveVariable(arg.name, variables, systemContext)
    // Optional, no default, not sent - bind SQL NULL. Postgres already
    // treats "LIMIT NULL" as "no limit" and "OFFSET NULL" as "OFFSET 0"
    // on its own, so no extra logic is needed here.
    params.push(typeof raw === "undefined" ? null : raw)
    return `$${params.length}`
  }

  private resolveSelect(
    select: SelectArg,
    aliases: Set<string>,
    variables: Map<string, VariableDeclaration>,
    systemContext: Record<string, unknown>
  ): SelectEntry[] {
    if (select.kind === "static") {
      return select.entries
    }
    const raw = this.resolveVariable(select.name, variables, systemContext)
    if (typeof raw === "undefined") {
      // Unlike SORTING/LIMIT/OFFSET, there's no sensible "nothing" a
      // SELECT can fall back to - a query has to select something.
      throw new Error(`CodeGeneration: variable "{{${select.name}}}" is optional but has no default, and SELECT(...) cannot be empty`)
    }
    if (typeof raw !== "string") {
      throw new Error(`CodeGeneration: variable "{{${select.name}}}" must be a string`)
    }
    return ParserV2.parseAdHocSelect(raw, aliases, `SELECT ({{${select.name}}})`)
  }

  // "*"/"alias.*" always expand into concrete, alias-prefixed columns
  // (using "schema") rather than becoming a literal SQL wildcard - a
  // bare "*" produces bare "id"/"name" column names with no per-table
  // disambiguation, which silently collide (and silently overwrite each
  // other client-side) the moment two joined tables share a column
  // name. Expanding always, even for a single table with no join, keeps
  // the output shape predictable regardless of what a chunk later joins
  // in.
  private renderSelectEntries(
    entries: SelectEntry[],
    aliasOrder: string[],
    aliases: Set<string>,
    variables: Map<string, VariableDeclaration>,
    systemContext: Record<string, unknown>,
    schema: AliasSchema | undefined,
    isCte: boolean
  ): string {
    const rendered: string[] = []
    for (const entry of entries) {
      if (entry.kind === "wildcard") {
        for (const alias of aliasOrder) {
          rendered.push(...this.expandWildcardAlias(alias, schema, isCte))
        }
      } else if (entry.kind === "aliasWildcard") {
        rendered.push(...this.expandWildcardAlias(entry.alias, schema, isCte))
      } else if (entry.kind === "count") {
        rendered.push(`COUNT(*) AS ${this.quoteIdent(entry.output)}`)
      } else if (entry.kind === "countDistinct") {
        const ref = this.resolveCountDistinctTarget(entry.target, aliases, variables, systemContext)
        rendered.push(`COUNT(DISTINCT ${this.quoteIdent(ref.alias)}.${this.quoteIdent(ref.column)}) AS ${this.quoteIdent(entry.output)}`)
      } else {
        const outputLabel = isCte ? this.quoteIdent(entry.output) : this.quoteOutputLabel(entry.ref.alias, entry.output)
        rendered.push(`${this.quoteIdent(entry.ref.alias)}.${this.quoteIdent(entry.ref.column)} AS ${outputLabel}`)
      }
    }
    return rendered.join(", ")
  }

  private resolveCountDistinctTarget(
    target: CountDistinctTarget,
    aliases: Set<string>,
    variables: Map<string, VariableDeclaration>,
    systemContext: Record<string, unknown>
  ): ColumnRef {
    if (target.kind === "column") {
      return target.ref
    }
    const raw = this.resolveVariable(target.name, variables, systemContext)
    if (typeof raw !== "string") {
      throw new Error(`CodeGeneration: variable "{{${target.name}}}" must be a string naming a column`)
    }
    return ParserV2.parseAdHocColumnRef(raw, aliases, `COUNT(DISTINCT {{${target.name}}})`)
  }

  private expandWildcardAlias(alias: string, schema: AliasSchema | undefined, isCte: boolean): string[] {
    const columns = schema?.[alias]
    if (!columns) {
      throw new Error(`CodeGeneration: SELECT uses "${alias}.*" (or a bare "*") but no schema was provided for alias "${alias}" - pass "schema" to compile()`)
    }
    return columns.map((column) => `${this.quoteIdent(alias)}.${this.quoteIdent(column)} AS ${isCte ? this.quoteIdent(column) : this.quoteOutputLabel(alias, column)}`)
  }

  // A required (no "_") dynamic term's value is never silently skipped
  // - several of these (permittedFields, roleCondition) are permission-
  // shaping, so a missing value must fail loudly rather than be treated
  // as "no restriction." An optional ("_"-prefixed) one, if not sent
  // and with no declared default, is simply DROPPED - "if this variable
  // was given, apply its logic; if not, this term just isn't part of
  // the query" - returning undefined here, filtered out by the caller
  // (chunk.condition's own top-level list, or this same function's
  // nested-group case just below).
  private generateConditionTerm(
    term: ConditionNode,
    variables: Map<string, VariableDeclaration>,
    systemContext: Record<string, unknown>,
    params: unknown[]
  ): string | undefined {
    if (term.kind === "dynamic") {
      const raw = this.resolveVariable(term.name, variables, systemContext)
      if (typeof raw === "undefined") {
        return undefined
      }
      if (typeof raw !== "string") {
        throw new Error(`CodeGeneration: variable "{{${term.name}}}" must be a string`)
      }
      const nested = ParserV2.parseAdHocCondition(raw, term.aliases, `CONDITION ({{${term.name}}})`)
      const rendered = nested
        .map((nestedTerm) => this.generateConditionTerm(nestedTerm, variables, systemContext, params))
        .filter((text): text is string => typeof text === "string")
      if (rendered.length === 0) {
        return undefined
      }
      return rendered.length > 1 ? `(${rendered.join(" AND ")})` : rendered[0]
    }
    if (term.kind === "orGroup") {
      const rendered = term.terms
        .map((nestedTerm) => this.generateConditionTerm(nestedTerm, variables, systemContext, params))
        .filter((text): text is string => typeof text === "string")
      if (rendered.length === 0) {
        return undefined
      }
      return rendered.length > 1 ? `(${rendered.join(" OR ")})` : rendered[0]
    }
    if (term.kind === "isNull") {
      const operand = this.generateConditionOperand(term.operand, variables, systemContext, params)
      return `${operand} IS ${term.negated ? "NOT " : ""}NULL`
    }
    if (term.kind === "notExists") {
      const sub = this.generateExistsSubqueryBody(term.subquery, systemContext, params)
      return `NOT EXISTS (${sub})`
    }
    const left = this.generateConditionOperand(term.left, variables, systemContext, params)
    const right = this.generateConditionOperand(term.right, variables, systemContext, params)
    if (term.kind === "in") {
      return `${left} = ANY(${right})`
    }
    if (term.kind === "like") {
      return `${left} ILIKE ${right}`
    }
    return `${left} ${term.operator} ${right}`
  }

  private generateConditionOperand(
    operand: ConditionOperand,
    variables: Map<string, VariableDeclaration>,
    systemContext: Record<string, unknown>,
    params: unknown[]
  ): string {
    if (operand.kind === "column") {
      return `${this.quoteIdent(operand.ref.alias)}.${this.quoteIdent(operand.ref.column)}`
    }
    if (operand.kind === "literal") {
      // Bound as a real parameter, same as every other value here -
      // never pasted into the SQL text, regardless of what characters
      // it contains.
      params.push(operand.value)
      return `$${params.length}`
    }
    if (operand.kind === "boolean") {
      params.push(operand.value)
      return `$${params.length}`
    }
    if (operand.kind === "generatedUuid") {
      // Nothing to bind - Postgres generates the value itself, once per
      // row, at execution time.
      return "gen_random_uuid()"
    }
    if (operand.kind === "currentTimestamp") {
      return "now()"
    }
    const raw = this.resolveVariable(operand.name, variables, systemContext)
    // Optional, no default, not sent - bind SQL NULL rather than error:
    // a comparison against NULL is a well-defined (if never-true) SQL
    // expression, unlike an empty SELECT or a nonexistent sort key.
    params.push(typeof raw === "undefined" ? null : raw)
    return `$${params.length}`
  }

  // "NOT EXISTS(...)"'s own body - FROM/LOOKUP*/CONDITION only, same as
  // generateSelectBody's own pieces, but deliberately ignores
  // SELECT/SORTING/LIMIT/OFFSET entirely (parseFromShapedChunk still
  // requires a SELECT(...) to parse, but an existence check only ever
  // cares whether any row matches, never which columns or how many -
  // "SELECT 1" is standard practice for exactly this reason, and avoids
  // needing a "schema" here just to maybe expand a wildcard nobody
  // will look at).
  private generateExistsSubqueryBody(chunk: SelectChunkAst, systemContext: Record<string, unknown>, params: unknown[]): string {
    let sql = `SELECT 1 FROM ${this.quoteQualifiedIdent(chunk.from.table)} AS ${this.quoteIdent(chunk.from.alias)}`
    for (const lookup of chunk.lookups) {
      sql += ` ${lookup.joinType} JOIN ${this.quoteQualifiedIdent(lookup.toTable)} AS ${this.quoteIdent(lookup.alias)} ON ${this.quoteIdent(lookup.anchor.alias)}.${this.quoteIdent(lookup.anchor.column)} = ${this.quoteIdent(lookup.alias)}.${this.quoteIdent(lookup.toColumn)}`
    }
    const conditionSql = chunk.condition
      .map((term) => this.generateConditionTerm(term, chunk.variables, systemContext, params))
      .filter((text): text is string => typeof text === "string")
    if (conditionSql.length > 0) {
      sql += ` WHERE ${conditionSql.join(" AND ")}`
    }
    return sql
  }

  private quoteIdent(name: string): string {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
      throw new Error(`CodeGeneration: invalid identifier "${name}"`)
    }
    return `"${name}"`
  }

  // Only FROM's own table name may carry one "schema.table" dot (see
  // parseFrom) - every other identifier in this grammar stays a single
  // bare word via quoteIdent above. A bare word still goes through here
  // unchanged; a dotted one is split and each half quoted separately
  // ("information_schema"."tables"), never as one quoted blob
  // ("information_schema.tables"), which Postgres would treat as a
  // single (nonexistent) identifier rather than a schema-qualified one.
  private quoteQualifiedIdent(name: string): string {
    const parts = name.split(".")
    if (parts.length > 2) {
      throw new Error(`CodeGeneration: invalid identifier "${name}"`)
    }
    return parts.map((part) => this.quoteIdent(part)).join(".")
  }

  private quoteOutputLabel(alias: string, output: string): string {
    this.quoteIdent(alias)
    this.quoteIdent(output)
    return `"${alias}.${output}"`
  }
}

// ---------------------------------------------------------------------
// 4. COMPILER
// A chunk's "pipelines" is a list of raw DSL source strings. Only a
// single entry is supported for now - multi-stage sequencing hasn't
// been redesigned yet for this language.

export interface ChunkV2 {
  id?: string
  version?: number
  pipelines: string[]
}

export class CompilerV2 {
  // One entry in, one-or-more compiled queries out - a chunk's
  // "pipelines" has always been an array, and there's no reason a chunk
  // can only ever run one query: each entry is compiled independently
  // (its own VARIABLES(...), its own FROM/CREATE/UPDATE/DELETE), all
  // sharing the one "systemContext" passed in, and the results come
  // back in the same order - index 0 is entry 0's result, and so on. A
  // resource that wants both its rows and a total count, for example,
  // declares two entries and gets two results back. A single COLUMNS(...)
  // entry is the one case that fans out into more than one result by
  // itself (one query per alias it declared) - see
  // CodeGenerationV2.generateColumns.
  compile(options: { chunk: ChunkV2; systemContext?: Record<string, unknown>; schema?: AliasSchema }): { sql: string; params: unknown[] }[] {
    const { chunk, systemContext = {}, schema } = options
    if (chunk.pipelines.length === 0) {
      throw new Error(`Tokenizer error: chunk.pipelines must have at least one entry`)
    }
    return chunk.pipelines.flatMap((pipeline) => {
      const ast = new ParserV2().parse(pipeline)
      return new CodeGenerationV2().generate(ast, systemContext, schema)
    })
  }

  // Structural check only (Tokenizer + Parser, no CodeGeneration) - so a
  // chunk can be validated before it's ever run, without needing a
  // value for every "{{name}}" it declares (those are only resolved at
  // compile-time, once real values exist). Checks every pipeline entry.
  validate(chunk: ChunkV2): { valid: boolean; error?: string } {
    try {
      if (chunk.pipelines.length === 0) {
        throw new Error(`Tokenizer error: chunk.pipelines must have at least one entry`)
      }
      for (const pipeline of chunk.pipelines) {
        new ParserV2().parse(pipeline)
      }
      return { valid: true }
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : String(error) }
    }
  }
}

// Alias -> real table name for a pipeline's own OUTER statement only -
// deliberately does NOT descend into any WITH(...) CTE's own FROM/
// LOOKUP*/USING aliases, since those are that CTE's own private working
// names, not part of what the statement itself returns (a "*"/"alias.*"
// wildcard can only ever appear in the outer SELECT/RETURNING, never
// inside a CTE body the same way - see generateSelectBody's own "isCte"
// handling, which renders CTE output bare instead of alias-prefixed).
// table-metadata.ts's getChunkAliasSchema/getChunkAliasOrder use this
// (replacing an earlier, independent regex scan that predated WITH/
// USING/LOOKUPL,R,F and silently matched the wrong clause once a CTE's
// own FROM came before the real one in the source text) to know which
// real tables' columns a wildcard needs to expand against, without
// exposing ParserV2 or the AST shape itself outside this module.
export function extractPipelineAliasTables(pipeline: string): Map<string, string> {
  const ast = new ParserV2().parse(pipeline)
  const aliasToTable = new Map<string, string>()
  if (ast.kind === "select" || ast.kind === "columns") {
    aliasToTable.set(ast.from.alias, ast.from.table)
    for (const lookup of ast.lookups) {
      aliasToTable.set(lookup.alias, lookup.toTable)
    }
  } else if (ast.kind === "create") {
    aliasToTable.set(ast.create.alias, ast.create.table)
  } else if (ast.kind === "update") {
    aliasToTable.set(ast.update.alias, ast.update.table)
  } else if (ast.kind === "delete") {
    aliasToTable.set(ast.delete.alias, ast.delete.table)
    for (const entry of ast.using) {
      aliasToTable.set(entry.alias, entry.table)
    }
  }
  return aliasToTable
}

// Which of a pipeline's own outer aliases actually need a real column
// list fetched for them - a bare "*" needs every alias in scope, an
// "alias.*" needs just that one, and a chunk whose SELECT/RETURNING is
// a "{{variable}}" (resolved later, from already-explicit readable
// columns - see permission-guard.ts's own "permittedFields") needs
// none, since there's no wildcard visible in the static AST to see.
// Exists so getChunkAliasSchema only ever queries information_schema
// for an alias genuinely being wildcard-expanded - without it, a USING/
// FROM alias that maps to a WITH(...) CTE (not a real persisted table,
// so information_schema has nothing for it) would fail even when
// nothing in the query actually wildcards that alias.
export function extractWildcardAliases(pipeline: string): Set<string> {
  const ast = new ParserV2().parse(pipeline)
  const selectArg =
    ast.kind === "select" ? ast.select : ast.kind === "delete" || ast.kind === "create" ? ast.returning : undefined
  if (!selectArg || selectArg.kind !== "static") {
    return new Set()
  }
  const aliasOrder =
    ast.kind === "select"
      ? [ast.from.alias, ...ast.lookups.map((lookup) => lookup.alias)]
      : ast.kind === "delete"
        ? [ast.delete.alias, ...ast.using.map((entry) => entry.alias)]
        : ast.kind === "create"
          ? [ast.create.alias]
          : []
  const wildcardAliases = new Set<string>()
  for (const entry of selectArg.entries) {
    if (entry.kind === "wildcard") {
      for (const alias of aliasOrder) {
        wildcardAliases.add(alias)
      }
    } else if (entry.kind === "aliasWildcard") {
      wildcardAliases.add(entry.alias)
    }
  }
  return wildcardAliases
}
