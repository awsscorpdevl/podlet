import type { ChunkV2 } from "@/lib/compiler/compiler"

// Backend chunks - the human-authored, uncompiled query definitions.
// See src/lib/compiler/compiler.ts's Tokenizer/Parser/CodeGeneration
// for how a chunk turns into a real SQL query. In-memory only (resets
// on server restart) - stands in for a real chunks table until one
// exists.
//
// Points at real tables (Students/AcademicClass) already in the
// connected client database.

export const fakeDb: { chunks: ChunkV2[] } = {
  chunks: [
    {
      id: "students.getFiltered",
      version: 1,
      pipelines: [`
FROM(AcademicClass AS AC),
LOOKUP(AC.id = Students.academicClassId) AS S,
SELECT({{permittedFields}}),
CONDITION({{roleCondition}}),
SORTING({{sortBy}}),
LIMIT({{limit}}),
OFFSET({{offset}})
`],
    },
  ],
}
