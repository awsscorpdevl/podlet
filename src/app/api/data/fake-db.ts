// Only holds backend chunks now - the static, uncompiled definitions.
// Actual data comes from the real Postgres database via
// src/lib/db/pool.ts, not a fake in-memory array - see route.ts's
// CodeGeneration/GET handler.

import { Keyword } from "@/lib/compiler/keywords"

export const fakeDb = {
  // Backend chunks - the human-authored, uncompiled query definitions.
  // See route.ts's Tokenizer/Parser/CodeGeneration for how a chunk turns
  // into a real SQL query. Stored here (not hardcoded in the route) so a
  // real system could add/update a backend just by writing a new row,
  // without touching route code. Typed loosely so this data file doesn't
  // need to import the route's types.
  //
  // Points at "User" - a real table that already exists in the connected
  // client database (see orchestration's auth-schema template).
  chunks: [
    {
      [Keyword.property.id]: "students.getFiltered",
      [Keyword.property.version]: 1,
      // A leading "_" makes a declared variable optional. "assign:
      // Keyword.variable.assign.input" means "read from the request" -
      // "default" is what's used instead of "skip" when nothing was
      // sent (so "?" with no params still gets LIMIT 10, page 1).
      // "_sorting"/"_academicClassId" have no default: an unsent sort or
      // filter just means "don't sort"/"don't filter", not "default to
      // something".
      [Keyword.property.variables]: [
        {
          [Keyword.property.type]: Keyword.variable.type.int,
          [Keyword.property.name]: "_limit",
          [Keyword.property.assign]: Keyword.variable.assign.input,
          [Keyword.property.default]: 10,
        },
        {
          [Keyword.property.type]: Keyword.variable.type.int,
          [Keyword.property.name]: "_page",
          [Keyword.property.assign]: Keyword.variable.assign.input,
          [Keyword.property.default]: 1,
        },
        {
          // A field->direction object, e.g. { name: "asc" }, built by
          // route.ts's parseQueryValues from "?sorting[field]=direction".
          // The nested list is a field-name allowlist: sorting by
          // anything other than these two fields is rejected, not
          // silently allowed. Deliberately non-overlapping with
          // "_filter"'s allowed field below - two containers nesting the
          // *same* name would have to agree on what it means, since
          // "$$name" resolves to one shared declaration either way.
          [Keyword.property.type]: Keyword.variable.type.object,
          [Keyword.property.name]: "_sorting",
          [Keyword.property.assign]: [
            {
              [Keyword.property.type]: Keyword.variable.type.string,
              [Keyword.property.name]: "name",
              [Keyword.property.assign]: Keyword.variable.assign.input,
            },
            {
              [Keyword.property.type]: Keyword.variable.type.string,
              [Keyword.property.name]: "AcademicClass.name",
              [Keyword.property.assign]: Keyword.variable.assign.input,
            },
          ],
        },
        {
          // "_filter" itself is never referenced directly (see the eager
          // container-validation pass in CodeGeneration.generate) - it
          // exists to declare that "academicClassId" is the only
          // filterable field, AND its nested "_academicClassId" is what
          // the WHERE clause's "$$_academicClassId" resolves through -
          // "array" type is what routes it to the "filter" bucket (see
          // resolveFilterPath).
          [Keyword.property.type]: Keyword.variable.type.array,
          [Keyword.property.name]: "_filter",
          [Keyword.property.assign]: [{
            [Keyword.property.type]: Keyword.variable.type.array,
            [Keyword.property.name]: "_academicClassId",
            [Keyword.property.assign]: Keyword.variable.assign.input,
          }],
        },
        {
          // Same allowlist idea as "_sorting" - only "name" and
          // "scholarId" can be searched, e.g. "?search[name]=ava" ->
          // "name" ILIKE '%ava%'. Multiple search fields sent at once are
          // ANDed (every specified field must match its own term).
          [Keyword.property.type]: Keyword.variable.type.object,
          [Keyword.property.name]: "_search",
          [Keyword.property.assign]: [
            {
              [Keyword.property.type]: Keyword.variable.type.string,
              [Keyword.property.name]: "name",
              [Keyword.property.assign]: Keyword.variable.assign.input,
            },
            {
              [Keyword.property.type]: Keyword.variable.type.string,
              [Keyword.property.name]: "scholarId",
              [Keyword.property.assign]: Keyword.variable.assign.input,
            },
          ],
        },
      ],

      [Keyword.property.op]: Keyword.query.select,
      [Keyword.property.from]: "Students",
      [Keyword.property.fields]: ["id", "name", "scholarId", "academicClassId", "AcademicClass.name"],
      [Keyword.property.join]: {
        [Keyword.property.table]: "AcademicClass",
        [Keyword.property.on]: {
          [Keyword.property.op]: Keyword.expression.equal,
          [Keyword.property.left]: "$academicClassId",
          [Keyword.property.right]: "$AcademicClass.id",
        },
      },
      // Whether the caller sent one class id or several,
      // "?filter[academicClassId]=..." always resolves to an array, so
      // CodeGeneration binds it once and matches with "= ANY(...)"
      // instead of needing a different query shape for "one" vs "many".
      [Keyword.property.where]: {
        [Keyword.property.op]: Keyword.expression.equal,
        [Keyword.property.left]: "$academicClassId",
        [Keyword.property.right]: "$$_academicClassId",
      },
      [Keyword.property.sort]: "$$_sorting",
      [Keyword.property.search]: "$$_search",
      [Keyword.property.limit]: "$$_limit",
      [Keyword.property.page]: "$$_page",
    },
  ] as unknown[],
}


