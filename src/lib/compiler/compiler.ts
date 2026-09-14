import { Keyword } from "./keywords"

// =====================================================================
// 1. BACKEND CHUNK
// The high-level, human-friendly shape of a backend, as stored (raw) in
// fakeDb.chunks - a universal query: what to do (op), which table
// (from), an optional column list (fields), an optional condition tree
// (where), and an optional row limit. A ref in a where/join.on/sort/
// limit/page expression is one of two things, told apart by its own
// syntax (never by whether a name happens to be declared), so a column
// and a variable can share the same name with no ambiguity:
//   - "$$name" (double "$") -> the variable declared as "name" in
//     `variables`. A plain name (no leading "_") is required -
//     CodeGeneration rejects the request if it's missing or doesn't
//     match the declared type. A leading "_" (e.g. "$$_limit") makes it
//     optional instead: missing just means "skip this clause" (drop the
//     whole WHERE for a missing where-operand; skip LIMIT/OFFSET/ORDER
//     BY for a missing limit/page/sort).
//   - any other single-"$" name (e.g. "$status") -> a column reference.
// =====================================================================

// One declared variable - e.g. { type: "int", name: "_limit", assign:
// "input", default: 10 }. "assign" is either the sentinel "input" (read
// from the request, looked up by `name` minus a leading "_") or any
// other value, used as-is as a constant, completely independent of the
// request (e.g. { type: "int", name: "_page", assign: 1 } always means
// page 1, no matter what the caller sends). "default" only matters when
// assign is "input" and the request didn't send a value - it's used
// instead of "reject"/"skip" for that case.
export interface VariableDeclaration {
  type: string
  name: string
  assign: unknown
  default?: unknown
}

export interface UniversalQueryChunk {
  id?: string
  version?: number
  // Every value this chunk reads from the request - e.g.
  // [{ type: "string", name: "userId", assign: "input" }] - so
  // "$$userId"/"$$_limit" in where/join.on/sort/limit/page are trusted as
  // those values instead of columns. A name with no leading "_" is
  // required; a leading "_" makes it optional (see the file-level
  // comment above for what "optional" means for each clause).
  variables?: VariableDeclaration[]
  op: string
  from: string
  fields?: string[]
  join?: { table: string; on: Record<string, unknown> }
  where?: Record<string, unknown>
  // Either a fixed list of sort keys, applied in order ("direction"
  // defaults to "asc" when omitted) - or a "$$name" ref to a declared
  // "object"-typed variable (a field->direction map, e.g.
  // { name: "asc" }).
  sort?: Array<{ field: string; direction?: string }> | string
  // Either a literal ("limit": 20) or a "$$name" ref to a declared
  // "int"-typed variable, resolved once real request values are
  // available, at CodeGeneration time.
  limit?: number | string
  // Page number (1-based). Requires `limit`, since a page needs a page
  // size to turn into a row offset: offset = (page - 1) * limit.
  page?: number | string
  // A "$$name" ref to a declared "object"-typed variable - same
  // allowlist-of-fields shape as sort, but instead of {field: direction}
  // each entry is {field: term}, ANDed together into a partial,
  // case-insensitive ("ILIKE '%term%'") match per field.
  search?: string
}

// =====================================================================
// 2. TOKENIZER
// Chunk -> Token[]. Walks the chunk (already a JS object, not raw text)
// and emits a flat, ordered stream of tokens. Nesting inside `where`
// isn't lost - EXPR_START/EXPR_END bracket each expression node, the
// same way parentheses would in real source text, so the Parser can
// still reconstruct the tree from a flat list.
// =====================================================================

type TokenType =
  | "QUERY_OP"
  | "FROM"
  | "VARIABLES"
  | "FIELDS"
  | "SORT"
  | "SEARCH"
  | "LIMIT"
  | "PAGE"
  | "JOIN_START"
  | "JOIN_TABLE"
  | "JOIN_END"
  | "EXPR_START"
  | "EXPR_END"
  | "EXPR_OP"
  | "REF"
  | "LITERAL"

interface Token {
  type: TokenType
  value?: unknown
}

// Basic/structural validation - is the raw chunk well-formed enough to
// even tokenize (right fields present, right JS types)? Kept separate
// from Tokenizer itself so the "what does a well-formed chunk look like"
// rules are readable on their own, independent of the tokenizing logic
// that uses them.
class TokenizerValidator {
  // Every key a chunk/expression/join is allowed to have. Anything else
  // is almost certainly a typo ("wehre" instead of "where") rather than
  // a deliberate extra field, and a typo'd *optional* key would
  // otherwise fail silently - the feature it names just never happens,
  // with no error at all - so this is the one check that catches that.
  private static readonly CHUNK_KEYS: string[] = [
    Keyword.property.id,
    Keyword.property.version,
    Keyword.property.variables,
    Keyword.property.op,
    Keyword.property.from,
    Keyword.property.fields,
    Keyword.property.join,
    Keyword.property.where,
    Keyword.property.sort,
    Keyword.property.search,
    Keyword.property.limit,
    Keyword.property.page,
  ]

  private static readonly EXPRESSION_KEYS: string[] = [
    Keyword.property.op,
    Keyword.property.left,
    Keyword.property.right,
  ]

  private static readonly JOIN_KEYS: string[] = [Keyword.property.table, Keyword.property.on]

  private static readonly SORT_KEYS: string[] = [Keyword.property.field, Keyword.property.direction]

  private static readonly VARIABLE_KEYS: string[] = [
    Keyword.property.type,
    Keyword.property.name,
    Keyword.property.assign,
    Keyword.property.default,
  ]

  protected validateQuery(query: UniversalQueryChunk): void {
    this.assertKnownKeys(query as unknown as Record<string, unknown>, TokenizerValidator.CHUNK_KEYS, "chunk")
    this.assertNonEmptyString(query.op, "chunk.op")
    this.assertNonEmptyString(query.from, "chunk.from")
    if (query.variables) {
      this.validateVariables(query.variables)
    }
    if (query.fields) {
      if (query.fields.length === 0) {
        throw new Error("Tokenizer error: chunk.fields, if present, must not be empty")
      }
      query.fields.forEach((field, i) => this.assertNonEmptyString(field, `chunk.fields[${i}]`))
    }
    if (query.sort) {
      if (typeof query.sort === "string") {
        this.assertVariableRefString(query.sort, "chunk.sort")
      } else {
        this.validateSort(query.sort)
      }
    }
    if (query.search) {
      this.assertVariableRefString(query.search, "chunk.search")
    }
    if (typeof query.limit !== "undefined") {
      this.assertScalarOrVariableRef(query.limit, "chunk.limit", 0)
    }
    if (typeof query.page !== "undefined") {
      this.assertScalarOrVariableRef(query.page, "chunk.page", 1)
      if (typeof query.limit === "undefined") {
        throw new Error("Tokenizer error: chunk.page requires chunk.limit (a page needs a page size)")
      }
    }
    if (query.join) {
      this.assertKnownKeys(query.join as unknown as Record<string, unknown>, TokenizerValidator.JOIN_KEYS, "chunk.join")
      this.assertNonEmptyString(query.join.table, "chunk.join.table")
      if (!query.join.on) {
        throw new Error("Tokenizer error: chunk.join.on is required when chunk.join is present")
      }
    }
  }

  protected validateExpressionNode(node: Record<string, unknown>): void {
    this.assertKnownKeys(node, TokenizerValidator.EXPRESSION_KEYS, "expression")
    if (typeof node[Keyword.property.op] === "undefined") {
      throw new Error('Tokenizer error: expression is missing "op"')
    }
    if (typeof node[Keyword.property.left] === "undefined" || typeof node[Keyword.property.right] === "undefined") {
      throw new Error('Tokenizer error: expression is missing "left" or "right"')
    }
  }

  protected validateSort(sort: Array<{ field: string; direction?: string }>): void {
    if (sort.length === 0) {
      throw new Error("Tokenizer error: chunk.sort, if present, must not be empty")
    }
    sort.forEach((entry, i) => {
      this.assertKnownKeys(entry as unknown as Record<string, unknown>, TokenizerValidator.SORT_KEYS, `chunk.sort[${i}]`)
      this.assertNonEmptyString(entry.field, `chunk.sort[${i}].field`)
      if (typeof entry.direction !== "undefined" && typeof entry.direction !== "string") {
        throw new Error(`Tokenizer error: chunk.sort[${i}].direction must be a string, got ${JSON.stringify(entry.direction)}`)
      }
    })
  }

  // "assign" being an array (rather than "input" or a constant) means
  // this variable is a container (sorting/filter) whose only allowed
  // field names are these nested declarations - so the same shape rules
  // apply recursively, one level of nesting at a time.
  protected validateVariables(variables: VariableDeclaration[], label = "chunk.variables"): void {
    if (variables.length === 0) {
      throw new Error(`Tokenizer error: ${label}, if present, must not be empty`)
    }
    const seen = new Set<string>()
    variables.forEach((entry, i) => {
      this.assertKnownKeys(entry as unknown as Record<string, unknown>, TokenizerValidator.VARIABLE_KEYS, `${label}[${i}]`)
      this.assertNonEmptyString(entry.name, `${label}[${i}].name`)
      this.assertNonEmptyString(entry.type, `${label}[${i}].type`)
      if (typeof entry.assign === "undefined") {
        throw new Error(`Tokenizer error: ${label}[${i}].assign is required`)
      }
      if (seen.has(entry.name)) {
        throw new Error(`Tokenizer error: ${label} has a duplicate name "${entry.name}"`)
      }
      seen.add(entry.name)
      if (Array.isArray(entry.assign)) {
        this.validateVariables(entry.assign as VariableDeclaration[], `${label}[${i}].assign`)
      }
    })
  }

  protected validateRefPath(path: string): void {
    if (path.length === 0) {
      throw new Error('Tokenizer error: ref must have a path after "$" (got just "$")')
    }
  }

  // limit/page can either be a literal integer (checked now, at compile
  // time) or a "$$name" variable ref (its actual value isn't known until
  // a request comes in, so it's re-checked in CodeGeneration instead).
  private assertScalarOrVariableRef(value: number | string, label: string, min: number): void {
    if (typeof value === "string") {
      this.assertVariableRefString(value, label)
      return
    }
    if (!Number.isInteger(value) || value < min) {
      throw new Error(`Tokenizer error: ${label} must be an integer >= ${min}, got ${value}`)
    }
  }

  private assertVariableRefString(value: string, label: string): void {
    if (!value.startsWith("$$") || value.length === "$$".length) {
      throw new Error(`Tokenizer error: ${label} must be a "$$name" variable ref, got ${JSON.stringify(value)}`)
    }
  }

  private assertNonEmptyString(value: unknown, label: string): void {
    if (typeof value !== "string" || value.length === 0) {
      throw new Error(`Tokenizer error: ${label} must be a non-empty string, got ${JSON.stringify(value)}`)
    }
  }

  private assertKnownKeys(obj: Record<string, unknown>, allowed: string[], label: string): void {
    for (const key of Object.keys(obj)) {
      if (!allowed.includes(key)) {
        throw new Error(`Tokenizer error: unknown key "${key}" in ${label} (expected one of: ${allowed.join(", ")})`)
      }
    }
  }
}

class Tokenizer extends TokenizerValidator {
  // Populated before any operand is tokenized, so tokenizeOperand can
  // tell a declared variable name apart from a column reference. Only
  // the name needs to be known here - what a name resolves to is
  // CodeGeneration's concern.
  private variables: Set<string> = new Set()

  // A nested declaration (found via an "assign" that's itself an array -
  // sorting/filter's field allowlist) is just as "$$"-referenceable as a
  // top-level one - e.g. "_filter"'s nested "_academicClassId" is what a
  // WHERE clause's "$$_academicClassId" resolves through, no separate
  // top-level duplicate needed. Two different containers are still free
  // to nest the *same* name only if they agree on what it means - give
  // each container its own non-overlapping field names to sidestep that
  // entirely.
  private static collectNames(variables: VariableDeclaration[]): Set<string> {
    const names = new Set<string>()
    for (const v of variables) {
      names.add(v.name)
      if (Array.isArray(v.assign)) {
        for (const nested of Tokenizer.collectNames(v.assign as VariableDeclaration[])) {
          names.add(nested)
        }
      }
    }
    return names
  }

  tokenize(query: UniversalQueryChunk): Token[] {
    this.validateQuery(query)
    this.variables = Tokenizer.collectNames(query.variables ?? [])

    const tokens: Token[] = [
      { type: "QUERY_OP", value: query.op },
      { type: "FROM", value: query.from },
    ]

    if (query.variables) {
      tokens.push({ type: "VARIABLES", value: query.variables })
    }
    if (query.fields) {
      tokens.push({ type: "FIELDS", value: query.fields })
    }
    if (query.join) {
      // The ON condition is tokenized exactly like a WHERE expression -
      // it's the same "condition tree" concept, just used to relate two
      // tables instead of filtering rows.
      tokens.push(
        { type: "JOIN_START" },
        { type: "JOIN_TABLE", value: query.join.table },
        ...this.tokenizeExpression(query.join.on),
        { type: "JOIN_END" }
      )
    }
    if (query.where) {
      tokens.push(...this.tokenizeExpression(query.where))
    }
    if (query.sort) {
      // A fixed list is used as-is; a "$$name" ref resolves to a
      // declared "object"-typed variable, same mechanism as limit/page.
      tokens.push({
        type: "SORT",
        value: typeof query.sort === "string" ? this.tokenizeVariableRef(query.sort) : query.sort,
      })
    }
    if (query.search) {
      tokens.push({ type: "SEARCH", value: this.tokenizeVariableRef(query.search) })
    }
    if (typeof query.limit !== "undefined") {
      tokens.push({ type: "LIMIT", value: this.tokenizeScalar(query.limit) })
    }
    if (typeof query.page !== "undefined") {
      tokens.push({ type: "PAGE", value: this.tokenizeScalar(query.page) })
    }

    return tokens
  }

  // Same literal-vs-ref split as tokenizeOperand, minus the "could be a
  // nested expression" case - limit/page are always a plain number or a
  // "$$name" variable ref, never a condition tree.
  private tokenizeScalar(value: number | string): ScalarRef {
    if (typeof value === "string") {
      return this.tokenizeVariableRef(value)
    }
    return { kind: "literal", value }
  }

  // "$$name" -> the variable declared as name - checked against
  // `variables` right here, same as tokenizeOperand does, so an
  // undeclared name is caught at tokenize time, not at request time.
  private tokenizeVariableRef(value: string): { kind: "variable"; name: string } {
    const name = value.slice(2)
    this.validateRefPath(name)
    if (!this.variables.has(name)) {
      throw new Error(`Tokenizer error: "$$${name}" is not declared in chunk.variables`)
    }
    return { kind: "variable", name }
  }

  private tokenizeExpression(node: Record<string, unknown>): Token[] {
    this.validateExpressionNode(node)

    return [
      { type: "EXPR_START" },
      { type: "EXPR_OP", value: node[Keyword.property.op] },
      ...this.tokenizeOperand(node[Keyword.property.left]),
      ...this.tokenizeOperand(node[Keyword.property.right]),
      { type: "EXPR_END" },
    ]
  }

  private tokenizeOperand(operand: unknown): Token[] {
    // A nested expression (another { op, left, right }) vs a leaf value.
    if (operand && typeof operand === "object" && Keyword.property.op in operand) {
      return this.tokenizeExpression(operand as Record<string, unknown>)
    }
    if (typeof operand === "string" && operand.startsWith("$$")) {
      // "$$name" always means "the variable declared as name" - the
      // double "$" is what makes this unambiguous, not a lookup against
      // `variables` (a column and a declared variable can freely share
      // one name, e.g. "$session" the column vs "$$session" the value).
      return [{ type: "REF", value: this.tokenizeVariableRef(operand) }]
    }
    if (typeof operand === "string" && operand.startsWith("$")) {
      const path = operand.slice(1)
      this.validateRefPath(path)
      return [{ type: "REF", value: { kind: "column", path } }]
    }
    return [{ type: "LITERAL", value: operand }]
  }
}

// =====================================================================
// 3. PARSER
// Token[] -> AST. Classic recursive descent: consume tokens in order,
// recursing into parseExpression/parseOperand whenever the token stream
// says there's a nested group (EXPR_START), same structure a parser for
// real source text would use.
// =====================================================================

interface QueryNode {
  op: string
  from: string
  // Keyed by name for O(1) lookup in CodeGeneration - the array shape is
  // only how the chunk authors it.
  variables?: Record<string, VariableDeclaration>
  fields?: string[]
  join?: JoinNode
  where?: ExpressionNode
  sort?: SortSpec
  search?: VariableRef
  limit?: ScalarRef
  page?: ScalarRef
}

interface JoinNode {
  table: string
  on: ExpressionNode
}

interface SortNode {
  field: string
  direction: "asc" | "desc"
}

// A fixed list, known in full at parse time - or a "$$name" ref to a
// declared "object"-typed variable, resolved in CodeGeneration.
type SortSpec = SortNode[] | VariableRef

interface ExpressionNode {
  op: string
  left: Operand
  right: Operand
}

type VariableRef = { kind: "variable"; name: string }

type Operand = ExpressionNode | { kind: "column"; path: string } | VariableRef | { kind: "literal"; value: unknown }

// A comparison's operand, once Tokenizer has already told a column
// reference apart from a declared variable - never a nested expression.
type ComparisonOperand = Exclude<Operand, ExpressionNode>

// limit/page are a plain number or a "$$name" ref to a declared
// "int"-typed variable - the same variable system as a where-operand,
// just never a column (a limit can't be a column reference).
type ScalarRef = { kind: "literal"; value: unknown } | VariableRef

// Semantic validation - the token stream can be perfectly well-formed
// (right token types in the right order) and still not make sense: an
// unrecognized op, or "and"/"or" combining two column refs instead of two
// conditions. Kept separate from Parser so "what does a valid AST look
// like" reads on its own, independent of the recursive-descent logic
// that builds it.
class ParserValidator {
  private static readonly BOOLEAN_OPS: string[] = [Keyword.expression.and, Keyword.expression.or]
  private static readonly COMPARISON_OPS: string[] = [
    Keyword.expression.equal,
    Keyword.expression.notEqual,
    Keyword.expression.greater,
    Keyword.expression.less,
    Keyword.expression.contains,
  ]

  protected validateQueryOp(op: string): void {
    if (!(Object.values(Keyword.query) as string[]).includes(op)) {
      throw new Error(`Semantic error: unknown query op "${op}"`)
    }
  }

  protected validateSortDirection(direction: string): void {
    if (!(Object.values(Keyword.direction) as string[]).includes(direction)) {
      throw new Error(`Semantic error: unknown sort direction "${direction}" (expected "asc" or "desc")`)
    }
  }

  protected validateVariableType(type: string): void {
    const known = Object.values(Keyword.variable.type) as string[]
    if (!known.includes(type)) {
      throw new Error(`Semantic error: unknown variable type "${type}" (expected one of: ${known.join(", ")})`)
    }
  }

  protected validateExpressionNode(node: ExpressionNode): void {
    const isBoolean = ParserValidator.BOOLEAN_OPS.includes(node.op)
    const isComparison = ParserValidator.COMPARISON_OPS.includes(node.op)
    if (!isBoolean && !isComparison) {
      throw new Error(`Semantic error: unknown expression op "${node.op}"`)
    }

    // and/or combine two sub-conditions, so their operands must
    // themselves be expressions - a comparison's operands must be the
    // opposite: a column ref or a literal value, never a nested
    // expression. Both rules live here so CodeGeneration can just trust
    // the AST it's handed instead of re-checking this itself.
    if (isBoolean) {
      this.assertIsExpression(node.left, "and/or")
      this.assertIsExpression(node.right, "and/or")
    } else {
      this.assertIsNotExpression(node.left, "comparison")
      this.assertIsNotExpression(node.right, "comparison")
    }
  }

  private assertIsExpression(operand: Operand, context: string): void {
    if (!("op" in operand)) {
      throw new Error(`Semantic error: ${context} operands must be expressions, not a plain ref/literal`)
    }
  }

  private assertIsNotExpression(operand: Operand, context: string): void {
    if ("op" in operand) {
      throw new Error(`Semantic error: a ${context}'s operands must be a ref or literal, not another expression`)
    }
  }
}

class Parser extends ParserValidator {
  private tokens: Token[] = []
  private position = 0

  parse(tokens: Token[]): QueryNode {
    this.tokens = tokens
    this.position = 0

    const op = this.consume("QUERY_OP").value as string
    this.validateQueryOp(op)

    const from = this.consume("FROM").value as string
    const variables = this.peek()?.type === "VARIABLES" ? this.parseVariables() : undefined
    const fields = this.peek()?.type === "FIELDS" ? (this.consume("FIELDS").value as string[]) : undefined
    const join = this.peek()?.type === "JOIN_START" ? this.parseJoin() : undefined
    const where = this.peek()?.type === "EXPR_START" ? this.parseExpression() : undefined
    const sort = this.peek()?.type === "SORT" ? this.parseSort() : undefined
    const search = this.peek()?.type === "SEARCH" ? (this.consume("SEARCH").value as VariableRef) : undefined
    const limit = this.peek()?.type === "LIMIT" ? (this.consume("LIMIT").value as ScalarRef) : undefined
    const page = this.peek()?.type === "PAGE" ? (this.consume("PAGE").value as ScalarRef) : undefined

    return { op, from, variables, fields, join, where, sort, search, limit, page }
  }

  private parseVariables(): Record<string, VariableDeclaration> {
    const list = this.consume("VARIABLES").value as VariableDeclaration[]
    const byName: Record<string, VariableDeclaration> = {}
    this.flattenVariables(list, byName)
    return byName
  }

  // Validates each declaration's type and stores it by name - a nested
  // one (sorting/filter's "assign" array) right alongside top-level ones,
  // since it's "$$"-referenceable too (see the Tokenizer.collectNames
  // comment for why two containers should give a shared field name one
  // consistent meaning, rather than each declaring their own).
  private flattenVariables(list: VariableDeclaration[], byName: Record<string, VariableDeclaration>): void {
    for (const declaration of list) {
      this.validateVariableType(declaration.type)
      byName[declaration.name] = declaration
      if (Array.isArray(declaration.assign)) {
        this.flattenVariables(declaration.assign as VariableDeclaration[], byName)
      }
    }
  }

  private parseSort(): SortSpec {
    const raw = this.consume("SORT").value as Array<{ field: string; direction?: string }> | VariableRef
    if (!Array.isArray(raw)) {
      // A "$$name" ref - the actual field list isn't known until a
      // request comes in, so CodeGeneration resolves and validates it.
      return raw
    }
    return raw.map((entry) => {
      const direction = entry.direction ?? Keyword.direction.asc
      this.validateSortDirection(direction)
      return { field: entry.field, direction: direction as "asc" | "desc" }
    })
  }

  private parseJoin(): JoinNode {
    this.consume("JOIN_START")
    const table = this.consume("JOIN_TABLE").value as string
    const on = this.parseExpression()
    this.consume("JOIN_END")
    return { table, on }
  }

  private parseExpression(): ExpressionNode {
    this.consume("EXPR_START")
    const op = this.consume("EXPR_OP").value as string
    const left = this.parseOperand()
    const right = this.parseOperand()
    this.consume("EXPR_END")

    const node = { op, left, right }
    this.validateExpressionNode(node)
    return node
  }

  private parseOperand(): Operand {
    const token = this.peek()
    if (token?.type === "EXPR_START") {
      return this.parseExpression()
    }
    if (token?.type === "REF") {
      // Tokenizer already decided column vs variable vs filter - Parser
      // just carries that shape through.
      this.position++
      return token.value as Operand
    }
    return { kind: "literal", value: this.consume("LITERAL").value }
  }

  private peek(): Token | undefined {
    return this.tokens[this.position]
  }

  private consume(expectedType: TokenType): Token {
    const token = this.tokens[this.position]
    if (!token || token.type !== expectedType) {
      throw new Error(`Parse error: expected ${expectedType}, got ${token?.type ?? "end of input"}`)
    }
    this.position++
    return token
  }
}

// =====================================================================
// 4. CODE GENERATION
// AST -> query. Turns the QueryNode into a real, parameterized SQL
// string plus its bound params - a variable/literal operand becomes a
// $1/$2/... placeholder; a bare column reference becomes a quoted
// identifier instead, since it names a column, not a value. Only SELECT
// is implemented - every other query/expression op throws a clear "not
// supported yet" error rather than silently doing the wrong thing.
// =====================================================================

// Thrown (and caught) only inside generate()'s WHERE handling, to signal
// "an optional ('_'-prefixed) variable's value wasn't sent" rather than a
// real error - see the comment above the WHERE block.
class MissingOptionalVariableError extends Error {}

class CodeGeneration {
  generate(query: QueryNode, values: Record<string, unknown>): { sql: string; params: unknown[] } {
    if (query.op !== Keyword.query.select) {
      throw new Error(`CodeGeneration: unsupported query op "${query.op}" (only "select" is implemented)`)
    }

    const variables = query.variables ?? {}
    // A container's (sorting/filter's) allowlist must be enforced even
    // when nothing in the chunk references it by name directly - e.g.
    // "_filter" itself is never used as a "$$_filter" ref anywhere; only
    // its nested "$$_academicClassId" is, in the WHERE clause. So every
    // container gets resolved once here, purely for that side effect.
    for (const [name, declaration] of Object.entries(variables)) {
      if (Array.isArray(declaration.assign)) {
        this.resolveVariable(name, variables, values)
      }
    }

    const params: unknown[] = []
    const fieldsSql = this.generateFields(query.fields, query.from, Boolean(query.join))

    let sql = `SELECT ${fieldsSql} FROM ${this.quoteIdent(query.from)}`

    if (query.join) {
      // The ON condition reuses the same expression codegen as WHERE -
      // relating two tables' columns is just another condition tree.
      sql += ` JOIN ${this.quoteIdent(query.join.table)} ON ${this.generateExpression(query.join.on, values, params, variables)}`
    }
    let hasWhere = false
    if (query.where) {
      // An optional ("_"-prefixed) variable that wasn't sent means "don't
      // filter on this", not an error, so the whole WHERE clause is
      // dropped instead. Any params already pushed while building it
      // (e.g. an earlier "and" branch) are rolled back with it. A
      // required variable is unaffected: a missing one is a real error,
      // not something to quietly skip.
      const paramsBeforeWhere = params.length
      try {
        sql += ` WHERE ${this.generateExpression(query.where, values, params, variables)}`
        hasWhere = true
      } catch (error) {
        if (!(error instanceof MissingOptionalVariableError)) {
          throw error
        }
        params.length = paramsBeforeWhere
      }
    }
    if (query.search) {
      // Same "optional, not an error" idea as WHERE: no "?search[...]"
      // sent at all just means "don't search" - generateSearchClause
      // returns undefined for that case.
      const searchSql = this.generateSearchClause(query.search, query.from, Boolean(query.join), values, params, variables)
      if (searchSql) {
        sql += hasWhere ? ` AND ${searchSql}` : ` WHERE ${searchSql}`
        hasWhere = true
      }
    }
    if (query.sort) {
      // An optional sort variable that wasn't sent just means "don't
      // sort" - generateSort returns undefined for that case (a
      // malformed value that *was* sent still throws, as a real error).
      const sortSql = this.generateSort(query.sort, query.from, Boolean(query.join), values, variables)
      if (sortSql) {
        sql += ` ORDER BY ${sortSql}`
      }
    }
    if (typeof query.limit !== "undefined") {
      // Same idea: an optional limit that wasn't sent means "don't
      // limit" - resolveScalarClause returns undefined for that case.
      const limitValue = this.resolveScalarClause(query.limit, values, variables, "limit", 0)
      if (typeof limitValue !== "undefined") {
        params.push(limitValue)
        sql += ` LIMIT $${params.length}`

        if (typeof query.page !== "undefined") {
          const pageValue = this.resolveScalarClause(query.page, values, variables, "page", 1)
          if (typeof pageValue !== "undefined") {
            params.push((pageValue - 1) * limitValue)
            sql += ` OFFSET $${params.length}`
          }
        }
      }
    }

    return { sql, params }
  }

  // A literal was already checked to be an integer by TokenizerValidator.
  // A "$$name" ref wasn't - resolveVariable checks it (via coerceVariable)
  // once real request values are available. undefined means "an optional
  // variable wasn't sent at all" (skip the clause); a value that was sent
  // but doesn't meet `min` still throws.
  private resolveScalarClause(
    operand: ScalarRef,
    values: Record<string, unknown>,
    variables: Record<string, VariableDeclaration>,
    label: string,
    min: number
  ): number | undefined {
    if (operand.kind === "literal") {
      return operand.value as number
    }
    const value = this.resolveVariable(operand.name, variables, values)
    if (typeof value === "undefined") {
      return undefined
    }
    // coerceVariable's "int" case already confirmed this is an integer -
    // only the clause-specific minimum is checked here.
    const num = value as number
    if (num < min) {
      throw new Error(`CodeGeneration: ${label} ("$$${operand.name}") must be >= ${min}, got ${num}`)
    }
    return num
  }
  // "id" (unqualified) means "the from-table's own id column" - but once
  // a join is active, an unqualified field is ambiguous if both tables
  // share a column name, so it gets auto-qualified with the from-table.
  // "AcademicClass.name" (qualified) is kept as-is, and aliased using its
  // full dotted path so it can't collide with the from-table's own
  // columns in the result row.
  private generateFields(fields: string[] | undefined, from: string, hasJoin: boolean): string {
    if (!fields || fields.length === 0) {
      return "*"
    }
    return fields
      .map((field) => {
        if (field.includes(".")) {
          return `${this.quoteQualifiedIdent(field)} AS "${field}"`
        }
        return hasJoin ? this.quoteQualifiedIdent(`${from}.${field}`) : this.quoteIdent(field)
      })
      .join(", ")
  }

  // Same qualify-when-joined rule as generateFields: a bare field is
  // ambiguous once a join is active, so it's qualified with the
  // from-table; "Table.column" is already explicit.
  private generateSort(
    sort: SortSpec,
    from: string,
    hasJoin: boolean,
    values: Record<string, unknown>,
    variables: Record<string, VariableDeclaration>
  ): string | undefined {
    const entries = Array.isArray(sort) ? sort : this.resolveSortVariable(sort, variables, values)
    if (!entries) {
      return undefined
    }
    return entries
      .map((entry) => {
        const ident = entry.field.includes(".")
          ? this.quoteQualifiedIdent(entry.field)
          : hasJoin
            ? this.quoteQualifiedIdent(`${from}.${entry.field}`)
            : this.quoteIdent(entry.field)
        return `${ident} ${entry.direction.toUpperCase()}`
      })
      .join(", ")
  }

  // A "$$name" ref to an "object"-typed variable resolves to an array of
  // single-key { field: direction } objects, one per sort key, in order -
  // e.g. the caller sent
  // ?sorting[name]=asc&sorting[AcademicClass.name]=desc, and route.ts's
  // parseQueryValues turned that into [{ name: "asc" },
  // { "AcademicClass.name": "desc" }]. Nothing here is trusted as raw
  // SQL: each field still goes through quoteIdent/quoteQualifiedIdent
  // above. undefined means "an optional sort variable wasn't sent" (skip
  // ORDER BY); a value that was sent but isn't a valid direction still
  // throws.
  private resolveSortVariable(
    ref: VariableRef,
    variables: Record<string, VariableDeclaration>,
    values: Record<string, unknown>
  ): SortNode[] | undefined {
    const raw = this.resolveVariable(ref.name, variables, values)
    if (typeof raw === "undefined") {
      return undefined
    }

    const entries = (raw as Array<Record<string, unknown>>).map((entry) => Object.entries(entry)[0])

    return entries.map(([field, direction]) => {
      if (typeof direction !== "string" || !(Object.values(Keyword.direction) as string[]).includes(direction)) {
        throw new Error(
          `CodeGeneration: sort ("$$${ref.name}") has an invalid direction "${direction}" for field "${field}" (expected "asc" or "desc")`
        )
      }
      return { field, direction: direction as "asc" | "desc" }
    })
  }

  // Same allowlist mechanism as sort, but each entry is { field: term }
  // instead of { field: direction } - ANDed together into a partial,
  // case-insensitive match per field, since a search covering several
  // fields at once should narrow the results (all specified fields must
  // match), not widen them. undefined means "no search sent" (skip);
  // params are bound the same way any other comparison value is.
  private generateSearchClause(
    ref: VariableRef,
    from: string,
    hasJoin: boolean,
    values: Record<string, unknown>,
    params: unknown[],
    variables: Record<string, VariableDeclaration>
  ): string | undefined {
    const raw = this.resolveVariable(ref.name, variables, values)
    if (typeof raw === "undefined") {
      return undefined
    }

    const conditions = (raw as Array<Record<string, unknown>>).map((entry) => {
      const [field, term] = Object.entries(entry)[0]
      if (typeof term !== "string" || term.length === 0) {
        throw new Error(`CodeGeneration: search ("$$${ref.name}") value for "${field}" must be a non-empty string, got ${JSON.stringify(term)}`)
      }
      const ident = field.includes(".")
        ? this.quoteQualifiedIdent(field)
        : hasJoin
          ? this.quoteQualifiedIdent(`${from}.${field}`)
          : this.quoteIdent(field)
      params.push(term)
      return `${ident} ILIKE ('%' || $${params.length} || '%')`
    })

    return conditions.length > 1 ? `(${conditions.join(" AND ")})` : conditions[0]
  }

  private generateExpression(
    node: ExpressionNode,
    values: Record<string, unknown>,
    params: unknown[],
    variables: Record<string, VariableDeclaration>
  ): string {
    switch (node.op) {
      case Keyword.expression.and:
        return `(${this.generateBooleanOperand(node.left, values, params, variables)} AND ${this.generateBooleanOperand(node.right, values, params, variables)})`
      case Keyword.expression.or:
        return `(${this.generateBooleanOperand(node.left, values, params, variables)} OR ${this.generateBooleanOperand(node.right, values, params, variables)})`
      case Keyword.expression.equal:
        return this.generateComparison(node, "=", values, params, variables)
      case Keyword.expression.notEqual:
        return this.generateComparison(node, "<>", values, params, variables)
      case Keyword.expression.greater:
        return this.generateComparison(node, ">", values, params, variables)
      case Keyword.expression.less:
        return this.generateComparison(node, "<", values, params, variables)
      case Keyword.expression.contains:
        return this.generateComparison(node, "ILIKE", values, params, variables)
      default:
        throw new Error(`CodeGeneration: unsupported expression op "${node.op}"`)
    }
  }

  // AND/OR's operands are guaranteed to be expressions by
  // ParserValidator.validateExpressionNode before CodeGeneration ever
  // sees this AST - no need to re-check the shape here.
  private generateBooleanOperand(
    operand: Operand,
    values: Record<string, unknown>,
    params: unknown[],
    variables: Record<string, VariableDeclaration>
  ): string {
    return this.generateExpression(operand as ExpressionNode, values, params, variables)
  }

  private generateComparison(
    node: ExpressionNode,
    sqlOperator: string,
    values: Record<string, unknown>,
    params: unknown[],
    variables: Record<string, VariableDeclaration>
  ): string {
    // Only "equal" gets ANY($n) treatment for a multi-value filter (an
    // IN-style match) - ">"/"<"/"<>" against several values at once
    // isn't well-defined, so those reject an array instead of guessing.
    const allowArray = node.op === Keyword.expression.equal
    const left = this.generateComparisonOperand(node.left as ComparisonOperand, values, params, variables, allowArray)
    const right = this.generateComparisonOperand(node.right as ComparisonOperand, values, params, variables, allowArray)
    // "contains" always wants a partial match - wrapping the bound
    // param in SQL "%" concatenation here (rather than expecting the
    // caller to include the "%"s) means the same right-hand value
    // resolution (literal/variable) works unchanged for every operator.
    if (sqlOperator === "ILIKE") {
      return `${left} ILIKE ('%' || ${right} || '%')`
    }
    return `${left} ${sqlOperator} ${right}`
  }

  // A comparison's operands are guaranteed to be a column/variable/
  // literal (never a nested expression) by
  // ParserValidator.validateExpressionNode.
  private generateComparisonOperand(
    operand: ComparisonOperand,
    values: Record<string, unknown>,
    params: unknown[],
    variables: Record<string, VariableDeclaration>,
    allowArray: boolean
  ): string {
    if (operand.kind === "literal") {
      params.push(operand.value)
      return `$${params.length}`
    }
    if (operand.kind === "variable") {
      const value = this.resolveVariable(operand.name, variables, values)
      if (typeof value === "undefined") {
        // Only reachable for an optional ("_"-prefixed) variable that
        // wasn't sent - caught by generate()'s WHERE handling, which
        // drops the whole clause for this.
        throw new MissingOptionalVariableError(operand.name)
      }
      if (Array.isArray(value)) {
        if (!allowArray) {
          throw new Error(`CodeGeneration: variable "$$${operand.name}" resolved to multiple values, only "equal" supports that`)
        }
        params.push(value)
        // node-postgres binds a JS array as a Postgres array, so
        // "= ANY($n)" matches if the column equals any one of them -
        // works the same whether the caller passed one value or many.
        return `ANY($${params.length})`
      }
      params.push(value)
      return `$${params.length}`
    }
    // operand.kind === "column": "id" -> "id", or qualified for a joined
    // table's column: "AcademicClass.id" -> "AcademicClass"."id".
    return this.quoteQualifiedIdent(operand.path)
  }

  // "compiler insure those variable are there":
  //   - `assign` is an array -> this is a container (sorting/filter):
  //     its nested declarations are a field-name allowlist, not values in
  //     their own right - anything the request sends under a field name
  //     that isn't declared there is rejected, not silently accepted.
  //   - `assign` is "input" -> read from the request. A name with no
  //     leading "_" is required (a missing value is a real error); a
  //     leading "_" (e.g. "_limit") makes it optional - falling back to
  //     `default` if one is declared, or to undefined otherwise (for the
  //     caller to treat as "skip this clause"). An "array"-typed variable
  //     is always a filter value, sourced from the "filter" bucket
  //     route.ts's parseQueryValues builds from "?filter[field]=a,b" -
  //     every other type is a flat top-level value.
  //   - anything else -> that value itself, a constant, independent of
  //     the request.
  private resolveVariable(name: string, variables: Record<string, VariableDeclaration>, values: Record<string, unknown>): unknown {
    const declaration = variables[name]
    if (Array.isArray(declaration.assign)) {
      return this.resolveContainerVariable(name, declaration, declaration.assign as VariableDeclaration[], values)
    }
    if (declaration.assign !== Keyword.variable.assign.input) {
      return this.coerceVariable(name, declaration.type, declaration.assign)
    }

    const isOptional = name.startsWith("_")
    const key = isOptional ? name.slice(1) : name
    const raw = declaration.type === Keyword.variable.type.array ? this.resolveFilterPath(values, key) : values[key]

    if (typeof raw === "undefined") {
      if (typeof declaration.default !== "undefined") {
        return this.coerceVariable(name, declaration.type, declaration.default)
      }
      if (isOptional) {
        return undefined
      }
      throw new Error(`CodeGeneration: variable "$$${name}" is required but was not provided`)
    }
    return this.coerceVariable(name, declaration.type, raw)
  }

  // Resolves sorting/filter's own array-of-single-key-objects value
  // (flat lookup, same optional/default rules as any other variable),
  // validates its shape directly (a container's declared "type" is just
  // descriptive - "object" for sorting, "array" for filter - the actual
  // shape check is the same either way), then rejects any entry whose
  // field isn't one of the nested declarations' names - e.g.
  // "?sorting[email]=asc" is refused if only "academicClassId" was
  // declared under "_sorting".
  private resolveContainerVariable(
    name: string,
    declaration: VariableDeclaration,
    allowed: VariableDeclaration[],
    values: Record<string, unknown>
  ): Array<Record<string, unknown>> | undefined {
    const isOptional = name.startsWith("_")
    const key = isOptional ? name.slice(1) : name
    const raw = typeof values[key] === "undefined" ? declaration.default : values[key]

    if (typeof raw === "undefined") {
      if (isOptional) {
        return undefined
      }
      throw new Error(`CodeGeneration: variable "$$${name}" is required but was not provided`)
    }
    if (!Array.isArray(raw) || raw.length === 0) {
      throw new Error(`CodeGeneration: variable "$$${name}" must be a non-empty array of single-key objects, got ${JSON.stringify(raw)}`)
    }

    const allowedFields = new Set(allowed.map((d) => (d.name.startsWith("_") ? d.name.slice(1) : d.name)))
    return raw.map((entry, i) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry) || Object.keys(entry).length !== 1) {
        throw new Error(`CodeGeneration: variable "$$${name}"[${i}] must be a single-key object, got ${JSON.stringify(entry)}`)
      }
      const field = Object.keys(entry)[0]
      if (!allowedFields.has(field)) {
        throw new Error(
          `CodeGeneration: "$$${name}" does not allow field "${field}" (allowed: ${[...allowedFields].join(", ")})`
        )
      }
      return entry as Record<string, unknown>
    })
  }

  private coerceVariable(name: string, type: string, raw: unknown): unknown {
    switch (type) {
      case Keyword.variable.type.string:
      case Keyword.variable.type.table:
        if (typeof raw !== "string" || raw.length === 0) {
          throw new Error(`CodeGeneration: variable "$$${name}" must be a non-empty string, got ${JSON.stringify(raw)}`)
        }
        return raw
      case Keyword.variable.type.int: {
        const value = Number(raw)
        if (!Number.isInteger(value)) {
          throw new Error(`CodeGeneration: variable "$$${name}" must be an integer, got ${JSON.stringify(raw)}`)
        }
        return value
      }
      case Keyword.variable.type.boolean:
        if (raw === "true" || raw === true) return true
        if (raw === "false" || raw === false) return false
        throw new Error(`CodeGeneration: variable "$$${name}" must be a boolean, got ${JSON.stringify(raw)}`)
      case Keyword.variable.type.object:
        // An array of single-key { field: value } objects, one per
        // entry, in the order the caller sent them - e.g. sorting's
        // [{ name: "asc" }, { "AcademicClass.name": "desc" }].
        if (!Array.isArray(raw) || raw.length === 0) {
          throw new Error(`CodeGeneration: variable "$$${name}" must be a non-empty array of single-key objects, got ${JSON.stringify(raw)}`)
        }
        raw.forEach((entry, i) => {
          if (!entry || typeof entry !== "object" || Array.isArray(entry) || Object.keys(entry).length !== 1) {
            throw new Error(`CodeGeneration: variable "$$${name}"[${i}] must be a single-key object, got ${JSON.stringify(entry)}`)
          }
        })
        return raw
      case Keyword.variable.type.array:
        if (!Array.isArray(raw) || raw.length === 0) {
          throw new Error(`CodeGeneration: variable "$$${name}" must be a non-empty array, got ${JSON.stringify(raw)}`)
        }
        return raw
      default:
        throw new Error(`CodeGeneration: variable "$$${name}" has an unrecognized type "${type}"`)
    }
  }

  // An "array"-typed variable named "academicClassId" reads from the
  // "filter" bucket route.ts's parseQueryValues builds from
  // "?filter[field]=..." - now an array of single-key objects
  // ([{ academicClassId: ["a", "b"] }]), so this searches for the entry
  // whose one key is `field`, rather than a flat property lookup.
  private resolveFilterPath(values: Record<string, unknown>, field: string): unknown {
    const filter = values[Keyword.property.filter]
    if (!Array.isArray(filter)) {
      return undefined
    }
    for (const entry of filter) {
      if (entry && typeof entry === "object" && field in entry) {
        return (entry as Record<string, unknown>)[field]
      }
    }
    return undefined
  }

  private quoteIdent(identifier: string): string {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(identifier)) {
      throw new Error(`Invalid identifier: "${identifier}"`)
    }
    return `"${identifier}"`
  }

  // "Table.column" -> "Table"."column"; a plain "column" -> "column".
  // Each segment is validated the same way quoteIdent does, just applied
  // per dot-separated part instead of the whole string at once.
  private quoteQualifiedIdent(path: string): string {
    return path.split(".").map((part) => this.quoteIdent(part)).join(".")
  }
}

// =====================================================================
// 5. COMPILER
// Orchestrates the three phases above - chunk -> Tokenizer -> Parser ->
// CodeGeneration -> { sql, params } - so callers only have to know about
// a single compile() call, not each phase individually.
// =====================================================================

export type ValidationResult = { valid: true } | { valid: false; error: string }

export class Compiler {
  compile(chunk: UniversalQueryChunk, values: Record<string, unknown>): { sql: string; params: unknown[] } {
    const tokens = new Tokenizer().tokenize(chunk)
    const ast = new Parser().parse(tokens)
    return new CodeGeneration().generate(ast, values)
  }

  // Tokenizing + parsing alone (no CodeGeneration) is enough to catch
  // every keyword/syntax mistake - neither stage needs the request's
  // input to check structure and meaning, only CodeGeneration needs
  // actual values to bind as SQL params.
  validate(chunk: UniversalQueryChunk): ValidationResult {
    try {
      const tokens = new Tokenizer().tokenize(chunk)
      new Parser().parse(tokens)
      return { valid: true }
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : String(error) }
    }
  }
}
