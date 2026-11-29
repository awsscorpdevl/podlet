import { getPool } from "@/lib/db/pool"
import { SchemaIntrospectionQuery } from "@/lib/db-query/schema-introspection-query"

export interface TableColumn {
  name: string
  type: string
  nullable: boolean
  primaryKey: boolean
}

export interface TableInfo {
  name: string
  columns: TableColumn[]
}

// Every table in the "public" schema with its columns (in table order),
// read straight from Postgres's own catalog - so it always matches the
// real database, whatever made the table.
export async function listTables(): Promise<TableInfo[]> {
  const introspection = new SchemaIntrospectionQuery(getPool())
  const [columns, primaryKeys] = await Promise.all([introspection.loadColumns(), introspection.loadPrimaryKeys()])

  const tables = new Map<string, TableColumn[]>()
  for (const column of columns) {
    const list = tables.get(column.table_name) ?? []
    list.push({
      name: column.column_name,
      type: column.data_type,
      nullable: column.is_nullable === "YES",
      primaryKey: primaryKeys.has(`${column.table_name}.${column.column_name}`),
    })
    tables.set(column.table_name, list)
  }

  return Array.from(tables, ([name, tableColumns]) => ({ name, columns: tableColumns })).sort((a, b) =>
    a.name.localeCompare(b.name)
  )
}
