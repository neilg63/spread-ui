import type { ColumnInfo, SchemaSummary } from '../api/types'

/**
 * Whether a worksheet has every column a schema's settings read from, as far as the
 * schema says which those are. A schema that names none cannot be judged, and does not fit.
 */
export function schemaFits(schema: SchemaSummary, columns: ColumnInfo[]): boolean {
  const wanted = schema.columns ?? []
  if (!wanted.length || !schema.version) return false
  const keys = new Set(columns.map((c) => c.key))
  return wanted.every((name) => keys.has(name))
}
