export interface ColumnSchema {
  name: string
  // Postgres's own type name (e.g. "uuid", "text", "integer") - not
  // normalized against orchestration's column-type vocabulary, since this
  // reads the database directly rather than orchestration's own metadata.
  dataType: string
  isNullable: boolean
  isPrimaryKey: boolean
  isUnique: boolean
}

export interface RelationSchema {
  // The table that owns the foreign key column.
  tableName: string
  columnName: string
  referencesTable: string
  referencesColumn: string
}

export interface TableSchema {
  name: string
  columns: ColumnSchema[]
}

export interface DatabaseSchema {
  tables: Map<string, TableSchema>
  relations: RelationSchema[]
}

// Map isn't JSON-serializable, so this is the shape actually stored in
// Redis - an array of tables instead of a Map keyed by name.
export interface SerializedDatabaseSchema {
  tables: TableSchema[]
  relations: RelationSchema[]
}

export function serializeSchema(schema: DatabaseSchema): SerializedDatabaseSchema {
  return { tables: Array.from(schema.tables.values()), relations: schema.relations }
}

export function deserializeSchema(serialized: SerializedDatabaseSchema): DatabaseSchema {
  return {
    tables: new Map(serialized.tables.map((table) => [table.name, table])),
    relations: serialized.relations,
  }
}
