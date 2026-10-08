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


// A plain, in-repo snapshot of the real "user" chunk as orchestration-
// backend currently serves it (pulled straight from GET /backend-
// chunks on 2026-10-07) - same sandbox pattern as STATIC_STUDENTS_CHUNK
// above, so "user"'s own inputType/pipeline design can be redesigned
// here freely without a DB write on every iteration. Unlike students
// (hand-curated), this is the generic buildFundamentalQueries template
// output verbatim - every column is a flat "TEXT"+"client" field,
// "create" requires all of them, "update" requires none but "id".
export const STATIC_USER_CHUNK: ResourceDefinition = {
  id: "user",
  version: 1,
  tableType: "fundamental",
  metadata: {
    alias: "U",
    table: "User",
    canCreate: true,
    canDelete: false,
    columns: [
      { column: "id", keyType: "primary", dataType: "uuid", canRead: true, canUpdate: false },
      { column: "uid", keyType: "none", dataType: "text", canRead: true, canUpdate: false },
      { column: "email", keyType: "none", dataType: "text", canRead: true, canUpdate: false },
      { column: "phone", keyType: "none", dataType: "text", canRead: null, canUpdate: null },
      { column: "username", keyType: "none", dataType: "text", canRead: true, canUpdate: false },
      { column: "userAccountType", keyType: "none", dataType: "text", canRead: false, canUpdate: false },
      // Architecture-level, not per-user - no PermissionRecord should
      // ever be able to make this readable, so it's forced here on the
      // chunk's own column metadata rather than left to per-user data.
      // "canUpdate" stays null (no override) - only canRead is decided
      // here.
      { column: "passwordHash", keyType: "none", dataType: "text", canRead: false, canUpdate: false },
      { column: "passwordChangedAt", keyType: "none", dataType: "timestamp with time zone", canRead: true, canUpdate: false },
      { column: "isEmailVerified", keyType: "none", dataType: "boolean", canRead: true, canUpdate: false },
      { column: "isPhoneVerified", keyType: "none", dataType: "boolean", canRead: true, canUpdate: false },
      { column: "status", keyType: "none", dataType: "text", canRead: true, canUpdate: true },
      { column: "failedLoginAttempts", keyType: "none", dataType: "integer", canRead: true, canUpdate: false },
      { column: "lockUntil", keyType: "none", dataType: "timestamp with time zone", canRead: true, canUpdate: false },
      { column: "lastLoginAt", keyType: "none", dataType: "timestamp with time zone", canRead: true, canUpdate: false },
      { column: "firstName", keyType: "none", dataType: "text", canRead: true, canUpdate: true },
      { column: "lastName", keyType: "none", dataType: "text", canRead: true, canUpdate: true },
      { column: "fileId", keyType: "none", dataType: "text", canRead: true, canUpdate: true },
      { column: "fileObjectKey", keyType: "none", dataType: "text", canRead: true, canUpdate: true },
      { column: "timezone", keyType: "none", dataType: "text", canRead: true, canUpdate: false },
      { column: "createdAt", keyType: "none", dataType: "timestamp with time zone", canRead: true, canUpdate: false , ignoreInUpdate: true , ignoreInCreate: true  },
      { column: "updatedAt", keyType: "none", dataType: "timestamp with time zone", canRead: true, canUpdate: false ,  ignoreInUpdate: true , ignoreInCreate: true  },
    ],
  },
  queries: [
    {
      requestName: "get",
      queryType: "default",
      inputType: {
        fields: { type: "FIELD_LIST", variable: "permittedFields", source: "system" },
        systemCondition: { type: "CONDITION", variable: "_systemCondition", source: "system" },
        clientConditions: { type: "CONDITION", variable: "_clientConditions", source: "client" },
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
  _sortBy = "U.id:asc",
  _limit = 10,
  _offset = 0
),
FROM(User AS U),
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
FROM(User AS U),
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
      queryType: "default",
      inputType: {
        id: { type: "TEXT", variable: "id", source: "client", required: true },
        uid: { type: "TEXT", variable: "uid", source: "client", required: true },
        email: { type: "TEXT", variable: "email", source: "client", required: true },
        phone: { type: "TEXT", variable: "phone", source: "client", required: true },
        username: { type: "TEXT", variable: "username", source: "client", required: true },
        userAccountType: { type: "TEXT", variable: "userAccountType", source: "client", required: true },
        passwordHash: { type: "TEXT", variable: "passwordHash", source: "client", required: true },
        passwordChangedAt: { type: "TEXT", variable: "passwordChangedAt", source: "client", required: true },
        isEmailVerified: { type: "TEXT", variable: "isEmailVerified", source: "client", required: true },
        isPhoneVerified: { type: "TEXT", variable: "isPhoneVerified", source: "client", required: true },
        status: { type: "TEXT", variable: "status", source: "client", required: true },
        failedLoginAttempts: { type: "TEXT", variable: "failedLoginAttempts", source: "client", required: true },
        lockUntil: { type: "TEXT", variable: "lockUntil", source: "client", required: true },
        lastLoginAt: { type: "TEXT", variable: "lastLoginAt", source: "client", required: true },
        firstName: { type: "TEXT", variable: "firstName", source: "client", required: true },
        lastName: { type: "TEXT", variable: "lastName", source: "client", required: true },
        fileId: { type: "TEXT", variable: "fileId", source: "client", required: true },
        fileObjectKey: { type: "TEXT", variable: "fileObjectKey", source: "client", required: true },
        timezone: { type: "TEXT", variable: "timezone", source: "client", required: true },
        createdAt: { type: "TEXT", variable: "createdAt", source: "client", required: true, actionBeforeSetValue: "SET_SYSTEM_CURRENT_TIMESTAMPZ" },
        updatedAt: { type: "TEXT", variable: "updatedAt", source: "client", required: true, actionBeforeSetValue: "SET_SYSTEM_CURRENT_TIMESTAMPZ" },
      },
      pipeline: [
        `
VARIABLES(
  id,
  uid,
  email,
  phone,
  username,
  userAccountType,
  passwordHash,
  passwordChangedAt,
  isEmailVerified,
  isPhoneVerified,
  status,
  failedLoginAttempts,
  lockUntil,
  lastLoginAt,
  firstName,
  lastName,
  fileId,
  fileObjectKey,
  timezone,
  createdAt,
  updatedAt
),
CREATE(User AS U),
VALUES(
  U.id = {{id}},
  U.uid = {{uid}},
  U.email = {{email}},
  U.phone = {{phone}},
  U.username = {{username}},
  U.userAccountType = {{userAccountType}},
  U.passwordHash = {{passwordHash}},
  U.passwordChangedAt = {{passwordChangedAt}},
  U.isEmailVerified = {{isEmailVerified}},
  U.isPhoneVerified = {{isPhoneVerified}},
  U.status = {{status}},
  U.failedLoginAttempts = {{failedLoginAttempts}},
  U.lockUntil = {{lockUntil}},
  U.lastLoginAt = {{lastLoginAt}},
  U.firstName = {{firstName}},
  U.lastName = {{lastName}},
  U.fileId = {{fileId}},
  U.fileObjectKey = {{fileObjectKey}},
  U.timezone = {{timezone}},
  U.createdAt = {{createdAt}},
  U.updatedAt = {{updatedAt}}
)
`,
      ],
    },
    {
      requestName: "update",
      queryType: "default",
      inputType: {
        systemCondition: { type: "CONDITION", variable: "_systemCondition", source: "system" },
        clientConditions: { type: "CONDITION", variable: "_clientConditions", source: "client" },
        id: { type: "TEXT", variable: "id", source: "client", required: true },
        uid: { type: "TEXT", variable: "_uid", source: "client" },
        email: { type: "TEXT", variable: "_email", source: "client" },
        phone: { type: "TEXT", variable: "_phone", source: "client" },
        username: { type: "TEXT", variable: "_username", source: "client" },
        userAccountType: { type: "TEXT", variable: "_userAccountType", source: "client" },
        passwordHash: { type: "TEXT", variable: "_passwordHash", source: "client" },
        passwordChangedAt: { type: "TEXT", variable: "_passwordChangedAt", source: "client" },
        isEmailVerified: { type: "TEXT", variable: "_isEmailVerified", source: "client" },
        isPhoneVerified: { type: "TEXT", variable: "_isPhoneVerified", source: "client" },
        status: { type: "TEXT", variable: "_status", source: "client" },
        failedLoginAttempts: { type: "TEXT", variable: "_failedLoginAttempts", source: "client" },
        lockUntil: { type: "TEXT", variable: "_lockUntil", source: "client" },
        lastLoginAt: { type: "TEXT", variable: "_lastLoginAt", source: "client" },
        firstName: { type: "TEXT", variable: "_firstName", source: "client" },
        lastName: { type: "TEXT", variable: "_lastName", source: "client" },
        fileId: { type: "TEXT", variable: "_fileId", source: "client" },
        fileObjectKey: { type: "TEXT", variable: "_fileObjectKey", source: "client" },
        timezone: { type: "TEXT", variable: "_timezone", source: "client" },
        createdAt: { type: "TEXT", variable: "_createdAt", source: "client", actionBeforeSetValue: "DROP_USER_VALUE" },
        updatedAt: { type: "TEXT", variable: "_updatedAt", source: "client", actionBeforeSetValue: "SET_SYSTEM_CURRENT_TIMESTAMPZ" },
      },
      pipeline: [
        `
VARIABLES(
  _systemCondition,
  _clientConditions,
  _uid,
  _email,
  _phone,
  _username,
  _userAccountType,
  _passwordHash,
  _passwordChangedAt,
  _isEmailVerified,
  _isPhoneVerified,
  _status,
  _failedLoginAttempts,
  _lockUntil,
  _lastLoginAt,
  _firstName,
  _lastName,
  _fileId,
  _fileObjectKey,
  _timezone,
  _createdAt,
  _updatedAt,
  id
),
UPDATE(User AS U),
VALUES(
  U.uid = {{_uid}},
  U.email = {{_email}},
  U.phone = {{_phone}},
  U.username = {{_username}},
  U.userAccountType = {{_userAccountType}},
  U.passwordHash = {{_passwordHash}},
  U.passwordChangedAt = {{_passwordChangedAt}},
  U.isEmailVerified = {{_isEmailVerified}},
  U.isPhoneVerified = {{_isPhoneVerified}},
  U.status = {{_status}},
  U.failedLoginAttempts = {{_failedLoginAttempts}},
  U.lockUntil = {{_lockUntil}},
  U.lastLoginAt = {{_lastLoginAt}},
  U.firstName = {{_firstName}},
  U.lastName = {{_lastName}},
  U.fileId = {{_fileId}},
  U.fileObjectKey = {{_fileObjectKey}},
  U.timezone = {{_timezone}},
  U.createdAt = {{_createdAt}},
  U.updatedAt = {{_updatedAt}}
),
CONDITION(
  U.id = {{id}} AND
  {{_systemCondition}} AND
  {{_clientConditions}}
)
`,
      ],
    },
    {
      requestName: "delete",
      queryType: "default",
      inputType: {
        id: { type: "TEXT_LIST", variable: "id", source: "client", required: true },
      },
      pipeline: [
        `
VARIABLES(
  id
),
DELETE(User AS U),
CONDITION(U.id IN {{id}})
`,
      ],
    },
    {
      requestName: "distinct-values",
      queryType: "default",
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
FROM(User AS U),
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
FROM(User AS U),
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
      queryType: "derived",
      pipeline: [
        `
FROM(User AS U),
COLUMNS(columnName, dataType)
`,
      ],
    },
  ],
}

export const STATIC_CHUNKS: Record<string, ResourceDefinition> = {
  [STATIC_USER_CHUNK.id]: STATIC_USER_CHUNK,
}
