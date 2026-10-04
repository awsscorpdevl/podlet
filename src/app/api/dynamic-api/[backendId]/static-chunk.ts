import type { ResourceDefinition } from "./route"

// A plain, in-repo snapshot of the real "students" chunk as
// orchestration-backend currently serves it (pulled straight from
// GET /backend-chunks on 2026-10-02) - editable here, compiled and run
// through the real pipeline (route.ts -> permission-guard.ts ->
// compiler.ts -> Postgres) exactly like the live one, but without
// touching orchestration-backend's DB on every iteration. Once a
// pipeline/request-shape change here is settled, port it into
// orchestration-backend's own template generator
// (backend-chunk-sync.service.ts's buildFundamentalQueries, plus
// seed-backend-chunks.ts for this hand-seeded "students"/"academic-
// class" pair) and run regenerate-fundamental-chunks so every already-
// synced chunk picks it up - then this file can go back to just being
// a snapshot, or be deleted.
export const STATIC_STUDENTS_CHUNK: ResourceDefinition = {
  id: "students",
  version: 1,
  tableType: "fundamental",
  metadata: {
    alias: "S",
    table: "Students",
    columns: [
      { column: "id", keyType: "primary", dataType: "text" },
      { column: "name", keyType: "none", dataType: "text" },
      { column: "scholarId", keyType: "none", dataType: "text" },
      {
        column: "academicClassId",
        keyType: "foreign",
        dataType: "text",
        backendChunkReference: "academic-class",
        backendChunkReferenceField: "id",
      },
    ],
  },
  queries: [
    {
      requestName: "get",
      // Schema-design in progress (see FieldDefinition in route.ts) -
      // "get" first, everything else later. "page" (not "offset") is
      // what the client actually sends; it still resolves to the
      // "_offset" variable, but only together with "limit" (offset =
      // (page-1)*limit via buildPagination) - a two-field computation,
      // not a plain passthrough, hence its own "PAGE" type instead of
      // "INTEGER". "_roleCondition" is declared even though nothing
      // populates it yet - a known, pre-existing gap (see this file's
      // "no real auth wired up" STUBs elsewhere), not new.
      inputType: {
        fields: { type: "FIELD_LIST", variable: "permittedFields", source: "system" },
        systemCondition: { type: "CONDITION", variable: "_systemCondition", source: "system" },
        clientConditions: { type: "CONDITION", variable: "_clientConditions", source: "client" },
        // Key is "sortBy" (not "sort") to match the request body field
        // name the frontend actually sends - see applyInputTypeGuard,
        // which reads a client-sourced entry's value from the request
        // body under this same key.
        sortBy: { type: "SORTING_LIST", variable: "_sortBy", source: "client" },
        limit: { type: "INTEGER", variable: "_limit", source: "client", default: 10 },
        page: { type: "INTEGER", variable: "_offset", source: "client", default: 1 },
      },
      pipeline: [
        `
VARIABLES(
  permittedFields,
  _systemCondition,
  _clientConditions,
  _sortBy = "S.id:asc",
  _limit = 10,
  _offset = 0
),
FROM(Students AS S),
SELECT({{permittedFields}}),
CONDITION(
  {{_systemCondition}} AND
  {{_clientConditions}}
),
SORTING({{_sortBy}}),
LIMIT({{_limit}}),
OFFSET({{_offset}})
`,
        `
VARIABLES(
  _systemCondition,
  _clientConditions
),
FROM(Students AS S),
SELECT(COUNT(*)),
CONDITION(
  {{_systemCondition}} AND
  {{_clientConditions}}
)
`,
      ],
    },
    {
      requestName: "create",
      // One new shape beyond "get"/"distinct-values": "TEXT"+"client",
      // a plain string passthrough. No per-field read check here, on
      // purpose - canCreate on the chunk already implies being able to
      // supply every one of its fields (there's no separate per-field
      // "canCreate" in the permission model the way "update" has
      // canUpdate). Every field is "required" - "create" needs all of
      // them, not a partial set - which is what makes applyInputType
      // Guard's own generic "missing + required throws" dispatch reject
      // an incomplete create, same as the completeness check this used
      // to do by hand. The coarse canCreate check itself stays
      // requestName-level, not a field entry.
      inputType: {
        id: { type: "TEXT", variable: "id", source: "client", required: true },
        name: { type: "TEXT", variable: "name", source: "client", required: true },
        scholarId: { type: "TEXT", variable: "scholarId", source: "client", required: true },
        academicClassId: { type: "TEXT", variable: "academicClassId", source: "client", required: true },
      },
      pipeline: [
        `
VARIABLES(
  id,
  name,
  scholarId,
  academicClassId
),
CREATE(Students AS S),
VALUES(
  S.id = {{id}},
  S.name = {{name}},
  S.scholarId = {{scholarId}},
  S.academicClassId = {{academicClassId}}
)
`,
      ],
    },
    {
      requestName: "update",
      // "id" stays "TEXT"+"client" (no separate type needed) but is
      // never in VALUES(...) - it's the row being targeted, not a value
      // being written, and its own canUpdate is always false (it's the
      // primary key), so it's excluded from the per-field canUpdate
      // check by name in applyInputTypeGuard's own "update" handling -
      // the same special status "id" always had, even before this
      // redesign. Marked "required" (missing throws, via the same
      // generic dispatch "create"'s own fields use) since "update"
      // always needs to know which row - unlike the other fields, which
      // stay unmarked since "update" is deliberately partial, an absent
      // one is fine. "systemCondition"/"clientConditions" are
      // additional, optional narrowing on top of "S.id = {{id}}" - not
      // yet populated for "systemCondition" (same pre-existing, known
      // gap as "get"'s own).
      inputType: {
        systemCondition: { type: "CONDITION", variable: "_systemCondition", source: "system" },
        clientConditions: { type: "CONDITION", variable: "_clientConditions", source: "client" },
        id: { type: "TEXT", variable: "id", source: "client", required: true },
        name: { type: "TEXT", variable: "_name", source: "client" },
        scholarId: { type: "TEXT", variable: "_scholarId", source: "client" },
        academicClassId: { type: "TEXT", variable: "_academicClassId", source: "client" },
      },
      pipeline: [
        `
VARIABLES(
  _systemCondition,
  _clientConditions,
  _name,
  _scholarId,
  _academicClassId,
  id
),
UPDATE(Students AS S),
VALUES(
  S.name = {{_name}},
  S.scholarId = {{_scholarId}},
  S.academicClassId = {{_academicClassId}}
),
CONDITION(
  S.id = {{id}} AND
  {{_systemCondition}} AND
  {{_clientConditions}}
)
`,
      ],
    },
    {
      requestName: "delete",
      // One new shape: "TEXT_LIST"+"client" - a bulk-capable target (one
      // id or several, same "IN" condition either way - see
      // backend-chunk-sync.service.ts's own "IN (not =)" reasoning).
      // Unlike "distinct-values"'s "FIELD" (client picks which column,
      // so it needs a canRead check), "id" here isn't client-chosen -
      // it's always the primary key, same as "update"'s own "id" - so
      // no per-field permission check, just required (applyInputType
      // Guard's own generic dispatch throws if it's missing). The
      // coarse canDelete check is requestName-level, not a field entry,
      // same pattern as "create"'s own canCreate.
      inputType: {
        id: { type: "TEXT_LIST", variable: "id", source: "client", required: true },
      },
      pipeline: [
        `
VARIABLES(
  id
),
DELETE(Students AS S),
CONDITION(S.id IN {{id}})
`,
      ],
    },
    {
      requestName: "distinct-values",
      // Same inputType-driven design as "get" (FIELD_LIST/CONDITION/
      // INTEGER all reused as-is), plus one new shape: "FIELD"+"client"
      // - which single column to fetch distinct values for. Unlike
      // SORTING/CONDITION (an unreadable reference is just dropped),
      // this request is entirely about the one field, so applyInputType
      // Guard treats an unreadable one as a hard error, not a silent
      // drop - same reasoning the old guard's own "field" handling had.
      // "_uniqueSort" has no inputType entry of its own - it's always
      // derived straight from the resolved field (DISTINCT with LIMIT/
      // OFFSET but no ORDER BY has no guaranteed row order between
      // pages), never an independent client input.
      inputType: {
        field: { type: "FIELD", variable: "_uniqueField", source: "client" },
        uniqueSort: { type: "SORTING", variable: "_uniqueSort", source: "system" },
        systemCondition: { type: "CONDITION", variable: "_systemCondition", source: "system" },
        clientConditions: { type: "CONDITION", variable: "_clientConditions", source: "client" },
        limit: { type: "INTEGER", variable: "_limit", source: "client", default: 10 },
        page: { type: "INTEGER", variable: "_offset", source: "client", default: 1 },
      },
      pipeline: [
        `
VARIABLES(
  _uniqueField,
  _uniqueSort,
  _systemCondition,
  _clientConditions,
  _limit = 10,
  _offset = 0
),
FROM(Students AS S),
SELECT(DISTINCT {{_uniqueField}}),
CONDITION(
  {{_systemCondition}} AND
  {{_clientConditions}}
),
SORTING({{_uniqueSort}}),
LIMIT({{_limit}}),
OFFSET({{_offset}})
`,
        `
VARIABLES(
  _uniqueField,
  _systemCondition,
  _clientConditions
),
FROM(Students AS S),
SELECT(COUNT(DISTINCT {{_uniqueField}})),
CONDITION(
  {{_systemCondition}} AND
  {{_clientConditions}}
)
`,
      ],
    },
    {
      requestName: "meta",
      pipeline: [
        `
FROM(Students AS S),
COLUMNS(columnName, dataType)
`,
      ],
    },
  ],
}

export const STATIC_CHUNKS: Record<string, ResourceDefinition> = {
  [STATIC_STUDENTS_CHUNK.id]: STATIC_STUDENTS_CHUNK,
}
