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

type TokenType = "LPAREN" | "RPAREN" | "COMMA" | "DOT" | "COLON" | "EQUALS" | "STAR" | "IDENT" | "VARIABLE" | "NUMBER" | "STRING" | "EOF"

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

export interface LookupClause {
  anchor: ColumnRef
  toTable: string
  toColumn: string
  alias: string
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
export type ConditionOperand = { kind: "column"; ref: ColumnRef } | { kind: "variable"; name: string } | { kind: "literal"; value: string }

export interface ComparisonNode {
  kind: "comparison"
  left: ConditionOperand
  right: ConditionOperand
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

export type ConditionNode = ComparisonNode | InNode | LikeNode | OrGroupNode | DynamicConditionNode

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

export interface SelectChunkAst {
  kind: "select"
  variables: Map<string, VariableDeclaration>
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
  create: CreateClause
  values: ValueAssignment[]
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
  delete: DeleteClause
  // Required, not optional - same reasoning as UPDATE's: a DELETE with
  // no WHERE empties the whole table, almost never what a chunk author
  // actually means.
  condition: ConditionNode[]
}

export type ChunkAst = SelectChunkAst | CreateChunkAst | UpdateChunkAst | DeleteChunkAst | ColumnsChunkAst

class ParserV2 {
  private tokens: Token[] = []
  private pos = 0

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

    const first = this.peekIdentUpper()
    if (first === "CREATE") {
      return this.parseCreateChunk(variables)
    }
    if (first === "UPDATE") {
      return this.parseUpdateChunk(variables)
    }
    if (first === "DELETE") {
      return this.parseDeleteChunk(variables)
    }
    return this.parseFromShapedChunk(variables)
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

  private parseDeleteChunk(variables: Map<string, VariableDeclaration>): DeleteChunkAst {
    this.expectKeyword("DELETE", "chunk")
    this.expect("LPAREN", "DELETE")
    const table = this.consumeIdent("DELETE")
    this.expectKeyword("AS", "DELETE")
    const alias = this.consumeIdent("DELETE")
    this.expect("RPAREN", "DELETE")

    if (this.peek().type === "COMMA") {
      this.pos++
    }

    // Required - see DeleteChunkAst.condition's comment.
    this.expectKeyword("CONDITION", "chunk")
    const condition = this.parseConditionArg(new Set([alias]))

    if (this.peek().type === "COMMA") {
      this.pos++
    }
    this.expect("EOF", "chunk")

    return { kind: "delete", variables, delete: { table, alias }, condition }
  }

  private parseCreateChunk(variables: Map<string, VariableDeclaration>): CreateChunkAst {
    this.expectKeyword("CREATE", "chunk")
    this.expect("LPAREN", "CREATE")
    const table = this.consumeIdent("CREATE")
    this.expectKeyword("AS", "CREATE")
    const alias = this.consumeIdent("CREATE")
    this.expect("RPAREN", "CREATE")

    if (this.peek().type === "COMMA") {
      this.pos++
    }

    const values = this.parseValuesArg(alias, "CREATE")

    if (this.peek().type === "COMMA") {
      this.pos++
    }
    this.expect("EOF", "chunk")

    return { kind: "create", variables, create: { table, alias }, values }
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

    const values = this.parseValuesArg(alias, "UPDATE")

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
  private parseValuesArg(alias: string, label: string): ValueAssignment[] {
    this.expectKeyword("VALUES", label)
    this.expect("LPAREN", "VALUES")
    const aliases = new Set([alias])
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

  private parseFromShapedChunk(variables: Map<string, VariableDeclaration>): SelectChunkAst | ColumnsChunkAst {
    let from: FromClause | undefined
    const lookups: LookupClause[] = []
    let select: SelectArg | undefined
    let columns: { columnNameLabel: string; dataTypeLabel: string } | undefined
    let condition: ConditionNode[] = []
    let sorting: SortingArg = { kind: "static", entries: [] }
    let limit: LimitOffsetArg | undefined
    let offset: LimitOffsetArg | undefined
    const aliases = new Set<string>()

    while (this.peek().type !== "EOF") {
      const keyword = this.consumeIdent("chunk").toUpperCase()

      if (keyword === "FROM") {
        if (from) {
          throw new Error(`Semantic error: chunk has more than one FROM(...)`)
        }
        from = this.parseFrom()
        aliases.add(from.alias)
      } else if (keyword === "LOOKUP") {
        const lookup = this.parseLookup(aliases)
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
    if (!select && !columns) {
      throw new Error(`Semantic error: chunk is missing SELECT(...) or COLUMNS(...)`)
    }

    if (columns) {
      if (condition.length > 0 || sorting.kind === "variable" || sorting.entries.length > 0 || limit || offset) {
        throw new Error(`Semantic error: COLUMNS(...) chunk cannot use CONDITION/SORTING/LIMIT/OFFSET`)
      }
      return { kind: "columns", variables, from, lookups, columnNameLabel: columns.columnNameLabel, dataTypeLabel: columns.dataTypeLabel }
    }

    return { kind: "select", variables, from, lookups, select: select as SelectArg, condition, sorting, limit, offset }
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

  private parseFrom(): FromClause {
    this.expect("LPAREN", "FROM")
    const table = this.consumeIdent("FROM")
    this.expectKeyword("AS", "FROM")
    const alias = this.consumeIdent("FROM")
    this.expect("RPAREN", "FROM")
    return { table, alias }
  }

  // LOOKUP(anchorAlias.column = newTable.column) AS alias - the left
  // side must already be declared; the right side is a fresh real
  // table name being joined in.
  private parseLookup(aliases: Set<string>): LookupClause {
    this.expect("LPAREN", "LOOKUP")
    const anchor = this.parseColumnRef("LOOKUP")
    if (!aliases.has(anchor.alias)) {
      throw new Error(`Semantic error: LOOKUP references alias "${anchor.alias}", which hasn't been declared yet`)
    }
    this.expect("EQUALS", "LOOKUP")
    const toTable = this.consumeIdent("LOOKUP")
    this.expect("DOT", "LOOKUP")
    const toColumn = this.consumeIdent("LOOKUP")
    this.expect("RPAREN", "LOOKUP")
    this.expectKeyword("AS", "LOOKUP")
    const alias = this.consumeIdent("LOOKUP")
    return { anchor, toTable, toColumn, alias }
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
  private parseSelectArg(aliases: Set<string>): SelectArg {
    this.expect("LPAREN", "SELECT")
    let distinct = false
    if (this.peekIdentUpper() === "DISTINCT") {
      this.pos++
      distinct = true
    }
    if (this.peek().type === "VARIABLE") {
      const name = this.peek().value as string
      this.pos++
      this.expect("RPAREN", "SELECT")
      return { kind: "variable", name, distinct }
    }
    const entries = this.parseSelectEntries("SELECT", aliases)
    this.expect("RPAREN", "SELECT")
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
  // "{{name}}" not immediately followed by "=", "IN", or "LIKE" is a
  // whole dynamic term; anything else is the left operand of a
  // comparison.
  private parseConditionTerm(label: string, aliases: Set<string>): ConditionNode {
    if (this.peek().type === "LPAREN") {
      return this.parseOrGroup(label, aliases)
    }
    const next = this.tokens[this.pos + 1]
    const nextIsOperator =
      next?.type === "EQUALS" || (next?.type === "IDENT" && ["IN", "LIKE"].includes((next.value as string).toUpperCase()))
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
    this.expect("EQUALS", label)
    const right = this.parseConditionOperand(label, aliases)
    return { kind: "comparison", left, right }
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
      return [this.generateCreate(chunk, systemContext)]
    }
    if (chunk.kind === "update") {
      return [this.generateUpdate(chunk, systemContext)]
    }
    if (chunk.kind === "delete") {
      return [this.generateDelete(chunk, systemContext)]
    }
    if (chunk.kind === "columns") {
      return this.generateColumns(chunk)
    }
    return [this.generateSelect(chunk, systemContext, schema)]
  }

  private generateSelect(chunk: SelectChunkAst, systemContext: Record<string, unknown>, schema?: AliasSchema): { sql: string; params: unknown[] } {
    const params: unknown[] = []
    const aliasOrder = [chunk.from.alias, ...chunk.lookups.map((lookup) => lookup.alias)]
    const aliases = new Set(aliasOrder)
    const variables = chunk.variables

    const selectEntries = this.resolveSelect(chunk.select, aliases, variables, systemContext)
    const distinctKeyword = chunk.select.distinct ? "DISTINCT " : ""
    let sql = `SELECT ${distinctKeyword}${this.renderSelectEntries(selectEntries, aliasOrder, aliases, variables, systemContext, schema)} FROM ${this.quoteIdent(chunk.from.table)} AS ${this.quoteIdent(chunk.from.alias)}`

    for (const lookup of chunk.lookups) {
      sql += ` INNER JOIN ${this.quoteIdent(lookup.toTable)} AS ${this.quoteIdent(lookup.alias)} ON ${this.quoteIdent(lookup.anchor.alias)}.${this.quoteIdent(lookup.anchor.column)} = ${this.quoteIdent(lookup.alias)}.${this.quoteIdent(lookup.toColumn)}`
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

    return { sql, params }
  }

  private generateCreate(chunk: CreateChunkAst, systemContext: Record<string, unknown>): { sql: string; params: unknown[] } {
    const params: unknown[] = []
    const columns = chunk.values.map((assignment) => this.quoteIdent(assignment.ref.column))
    const placeholders = chunk.values.map((assignment) => this.generateConditionOperand(assignment.value, chunk.variables, systemContext, params))
    const sql = `INSERT INTO ${this.quoteIdent(chunk.create.table)} AS ${this.quoteIdent(chunk.create.alias)} (${columns.join(", ")}) VALUES (${placeholders.join(", ")})`
    return { sql, params }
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

  private generateDelete(chunk: DeleteChunkAst, systemContext: Record<string, unknown>): { sql: string; params: unknown[] } {
    const params: unknown[] = []
    const conditionSql = chunk.condition
      .map((term) => this.generateConditionTerm(term, chunk.variables, systemContext, params))
      .filter((text): text is string => typeof text === "string")
    // Same reasoning as UPDATE's guard above - refuse rather than run
    // an unconditional DELETE.
    if (conditionSql.length === 0) {
      throw new Error(`CodeGeneration: DELETE's CONDITION(...) resolved to nothing - refusing to run an unconditional DELETE`)
    }
    const sql = `DELETE FROM ${this.quoteIdent(chunk.delete.table)} AS ${this.quoteIdent(chunk.delete.alias)} WHERE ${conditionSql.join(" AND ")}`
    return { sql, params }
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
    schema?: AliasSchema
  ): string {
    const rendered: string[] = []
    for (const entry of entries) {
      if (entry.kind === "wildcard") {
        for (const alias of aliasOrder) {
          rendered.push(...this.expandWildcardAlias(alias, schema))
        }
      } else if (entry.kind === "aliasWildcard") {
        rendered.push(...this.expandWildcardAlias(entry.alias, schema))
      } else if (entry.kind === "count") {
        rendered.push(`COUNT(*) AS ${this.quoteIdent(entry.output)}`)
      } else if (entry.kind === "countDistinct") {
        const ref = this.resolveCountDistinctTarget(entry.target, aliases, variables, systemContext)
        rendered.push(`COUNT(DISTINCT ${this.quoteIdent(ref.alias)}.${this.quoteIdent(ref.column)}) AS ${this.quoteIdent(entry.output)}`)
      } else {
        rendered.push(`${this.quoteIdent(entry.ref.alias)}.${this.quoteIdent(entry.ref.column)} AS ${this.quoteOutputLabel(entry.ref.alias, entry.output)}`)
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

  private expandWildcardAlias(alias: string, schema?: AliasSchema): string[] {
    const columns = schema?.[alias]
    if (!columns) {
      throw new Error(`CodeGeneration: SELECT uses "${alias}.*" (or a bare "*") but no schema was provided for alias "${alias}" - pass "schema" to compile()`)
    }
    return columns.map((column) => `${this.quoteIdent(alias)}.${this.quoteIdent(column)} AS ${this.quoteOutputLabel(alias, column)}`)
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
    const left = this.generateConditionOperand(term.left, variables, systemContext, params)
    const right = this.generateConditionOperand(term.right, variables, systemContext, params)
    if (term.kind === "in") {
      return `${left} = ANY(${right})`
    }
    if (term.kind === "like") {
      return `${left} ILIKE ${right}`
    }
    return `${left} = ${right}`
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
    const raw = this.resolveVariable(operand.name, variables, systemContext)
    // Optional, no default, not sent - bind SQL NULL rather than error:
    // a comparison against NULL is a well-defined (if never-true) SQL
    // expression, unlike an empty SELECT or a nonexistent sort key.
    params.push(typeof raw === "undefined" ? null : raw)
    return `$${params.length}`
  }

  private quoteIdent(name: string): string {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
      throw new Error(`CodeGeneration: invalid identifier "${name}"`)
    }
    return `"${name}"`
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
