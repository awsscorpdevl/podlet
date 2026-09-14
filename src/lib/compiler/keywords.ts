export const Keyword = {
  declaration: {
    chunk: "chunk",
    steps: "steps",
  },

  operation: {
    findOne: "db.findOne",
    findMany: "db.findMany",
    return: "return",
  },

  property: {
    id: "id",
    version: "version",
    op: "op",
    table: "table",
    where: "where",
    limit: "limit",
    value: "value",
    from: "from",
    fields: "fields",
    left: "left",
    right: "right",
    join: "join",
    on: "on",
    page: "page",
    sort: "sort",
    search: "search",
    field: "field",
    direction: "direction",
    variables: "variables",
    // The request-values bucket an "array"-typed variable reads from -
    // route.ts's parseQueryValues builds it from "?filter[field]=a,b".
    filter: "filter",
    // Each variable declaration's own fields.
    type: "type",
    name: "name",
    assign: "assign",
    default: "default",
  },

  direction: {
    asc: "asc",
    desc: "desc",
  },

  // A chunk declares each value it reads from the request here - e.g.
  // { type: "string", name: "userId", assign: "input" } - and
  // CodeGeneration enforces both that the value was actually sent and
  // that it matches this type, before "$$userId" anywhere in
  // where/join.on/sort/limit/page is trusted as that value.
  variable: {
    type: {
      string: "string",
      int: "int",
      boolean: "boolean",
      // A field->direction map, e.g. { name: "asc" } - used for sort.
      object: "object",
      // One or more values to match with "= ANY(...)" - used for a
      // filter. Always sourced from the "filter" bucket route.ts builds
      // from "?filter[field]=a,b".
      array: "array",
      // Reserved for a future "pick which table" feature - not enforced
      // as anything more than a non-empty string yet.
      table: "table",
    },
    // What a declared variable's "assign" field can mean: either read
    // from the request (the sentinel "input") or, for any other value,
    // that value itself - a constant, independent of the request.
    assign: {
      input: "input",
    },
  },

  // The universal query language - a QUERY node describes what to do
  // (select/insert/update/... a table), an EXPRESSION node describes a
  // condition (equal/and/or/...) as a recursive { op, left, right } tree.
  // Not wired into Compiler/Runtime yet - see universalQueryExample in
  // ./data/fake-db.ts for the target shape.
  query: {
    select: "select",
    from: "from",
    where: "where",
    join: "join",
    group: "group",
    sort: "sort",
    limit: "limit",
    offset: "offset",
    insert: "insert",
    update: "update",
    delete: "delete",
    return: "return",
  },

  expression: {
    equal: "equal",
    notEqual: "notEqual",
    greater: "greater",
    less: "less",
    and: "and",
    or: "or",
    not: "not",
    add: "add",
    subtract: "subtract",
    multiply: "multiply",
    divide: "divide",
    function: "function",
    // Partial, case-insensitive match (SQL ILIKE '%term%') - used for
    // search, unlike "equal"'s exact match.
    contains: "contains",
  },
} as const
