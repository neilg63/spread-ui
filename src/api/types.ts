/**
 * Shapes of spreadsheet-api's requests and responses. The mapping document mirrors
 * `src/sheet/mapping.rs` in the API: it lists only overrides, and the API rejects
 * properties it does not know.
 */

export type FieldType = 'auto' | 'string' | 'integer' | 'number' | 'boolean' | 'date' | 'datetime' | 'time' | 'array'
export type DateTimeStyle = 'full' | 'simple' | 'date' | 'time' | 'hm'
export type ColumnNames = 'header' | 'header_numbered' | 'a1' | 'numbered'
export type Unmapped = 'keep' | 'drop'
export type ImportMode = 'replace' | 'upsert' | 'append'

/** How the worksheet is read, before any column is mapped. */
export interface SourceOptions {
  header_row?: number
  header_rows?: number
  data_start?: number
  no_header?: boolean
  column_names?: ColumnNames
  decimal_comma?: boolean
  datetime?: DateTimeStyle
  max_rows?: number
}

/** A placement in the core library's KeySegment tree; a plain string is a flat key. */
export type KeySegment =
  | string
  | { type: 'excluded' }
  | { type: 'simple'; key: string }
  | { type: 'object'; key: string; next: KeySegment }
  | { type: 'array'; container: string; identifier: string | number; key_field: string; next: KeySegment }
  | { type: 'inner_object'; identifier: string | number; field: string; next: KeySegment }
  | { type: 'plain_array'; container: string }

/** Other columns joined onto a field: as text, or a date and a time as one datetime. */
export interface FieldJoin {
  /** The other columns, in the order their cells follow the field's own. */
  with: string[]
  mode?: 'text' | 'datetime'
  /** What goes between the cells of a text join; a space unless given. */
  separator?: string
  keep_empty?: boolean
  keep_sources?: boolean
}

/** A cell split into named parts: `1024x800` as `{ width, height }`. */
export interface FieldParts {
  names: string[]
  /** What parts the cell; a comma unless given. */
  separator?: string
}

export interface FieldMapping {
  source: string
  path?: string
  key?: KeySegment
  type?: FieldType
  format?: string
  precision?: number
  default?: string | number | boolean
  datetime?: DateTimeStyle
  decimal_comma?: boolean
  required?: boolean
  /** Leave the key out of rows where the cell is empty. */
  omit_empty?: boolean
  description?: string
  filterable?: boolean
  sortable?: boolean
  searchable?: boolean
  exclude?: boolean
  join?: FieldJoin
  parts?: FieldParts
}

export interface PatternMapping {
  source: string
  target: string
  type?: FieldType
  format?: string
}

export type FilterOp =
  | 'eq'
  | 'ne'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'between'
  | 'not_between'
  | 'starts_with'
  | 'ends_with'
  | 'contains'
  | 'in'
  | 'not_in'
  | 'any'
  | 'not_empty'
  | 'empty'

export interface FilterRule {
  field: string
  op: FilterOp
  value?: unknown
  case_sensitive?: boolean
}

export type FilterNode = { all: FilterNode[] } | { any: FilterNode[] } | { not: FilterNode } | FilterRule

export interface MappingDoc {
  title?: string
  description?: string
  collection?: string
  source?: SourceOptions
  primary_key?: string[]
  fields?: FieldMapping[]
  patterns?: PatternMapping[]
  exclude?: string[]
  exclude_paths?: string[]
  filter?: string | FilterNode
  omit_nulls?: boolean
  unmapped?: Unmapped
}

/** A problem in a mapping document, addressed by a path into it such as `fields[2].format`. */
export interface MappingError {
  path: string
  message: string
}

/** One source column of a worksheet, as the API describes it. */
export interface ColumnInfo {
  /** 1-based position in the sheet. */
  index: number
  /** Spreadsheet letter: A, B … AA. */
  letter: string
  /** The natural key: the header text in snake_case. */
  key: string
  /** The type detected from the first rows. */
  type: string
  samples: unknown[]
}

export interface FieldSpec {
  path: string
  type: string
  required: boolean
  searchable: boolean
  filterable: boolean
  sortable: boolean
}

export type Row = Record<string, unknown>

/** A pattern rule the sheet's own column names invite: columns that start or end the same. */
export interface PatternSuggestion {
  source: string
  target: string
  /** Where the text the columns share stands in their names. */
  shared: 'start' | 'end'
  shared_text: string
  /** The name the pattern gives the part that differs. */
  capture: string
  columns: string[]
  /** The part of each column's name that differs, in the order of `columns`. */
  values: string[]
}

/** The mapping-screen view of one worksheet. */
export interface SheetOverview {
  dataset_id: string
  sheet: string | null
  sheet_index: number
  header_row: number | null
  data_start: number
  row_count: number
  columns: ColumnInfo[]
  /** Absent from an API older than the suggestions. */
  pattern_suggestions?: PatternSuggestion[]
  mapping: MappingDoc
  mapping_errors: MappingError[]
  field_spec: FieldSpec[]
  rows: Row[]
  collection?: { id: string; name: string; reused_mapping: boolean }
  /** How the sheet compares with the dataset it was uploaded into, or whose settings it borrowed. */
  compatibility?: Compatibility
  schema_version?: { id: string; version: number; status: string }
  /** The schema the sheet's settings are a version of. Absent from an API older than schema names. */
  schema?: SchemaInfo
}

/** A schema as a dataset names it. */
export interface SchemaInfo {
  id: string
  name: string
  description: string | null
  /** False while it still has the name it was given from its collection. */
  custom: boolean
}

/** A schema in the account's list: its current version and fields, and what uses it. */
export interface SchemaSummary extends SchemaInfo {
  version: { id: string; version: number; status: string } | null
  versions: number
  fields: { path: string; type: string; required: boolean }[]
  primary_key: string[]
  /** The columns its settings read from, as far as they can be told: a sheet that has them all can use it. */
  columns?: string[]
  /** How many datasets were made with a version of it. */
  datasets: number
  collections: { id: string; name: string }[]
  created_at: string
  updated_at: string
}

export interface SchemaList {
  total: number
  start: number
  limit: number
  schemas: SchemaSummary[]
}

/** A worksheet read with another dataset's settings, or a schema's, compared with its output fields. */
export interface Compatibility {
  /** `kind` is `schema` when the sheet was read with a schema; absent or `dataset` otherwise. */
  with: { id: string; name: string; kind?: 'dataset' | 'schema' }
  /** True for an upload into the dataset, whose rows it adds to; false when only its settings were borrowed. */
  joins: boolean
  compatible: boolean
  /** Output fields the dataset has and this sheet does not. */
  missing: string[]
  /** Output fields this sheet has and the dataset does not. */
  added: string[]
  changed: { path: string; was: string; now: string }[]
  primary_key: string[]
  /** Fields of the primary key this sheet has no value for. */
  key_missing: string[]
}

export interface Allowance {
  plan: string
  imports_left_hour: number
  max_rows: number
  credits: number
  features: string[]
}

export interface UploadInfo {
  id: string
  filename: string
  size: number
  source_kind: string
  sheets: string[]
}

export interface SkippedSheet {
  sheet: string | null
  sheet_index: number
  reason: string
}

export interface UploadResponse {
  upload: UploadInfo
  datasets: SheetOverview[]
  skipped: SkippedSheet[]
  allowance?: Allowance
}

export interface DatasetSummary {
  id: string
  name: string
  sheet: string | null
  /** `mapping`, `importing`, `imported`, `superseded`, `failed` or `expired`. */
  status: string
  collection: { id: string; name: string; current: string | null }
  /** Who may read the rows: `unlisted` (anyone with the id), `public` or `private`. */
  visibility: 'unlisted' | 'public' | 'private'
  schema_version: { id: string; version: number; status: string }
  schema?: SchemaInfo
  /** Which import of its collection this is, from 1. */
  series?: number
  primary_key: string[]
  num_rows: number
  num_invalid: number
  error: string | null
  filename: string | null
  /** False once the source file has been deleted: the mapping can no longer be changed. */
  source_available: boolean
  created_at: string
  imported_at: string | null
  mapping_deadline: string | null
  expires_at: string | null
}

export interface ConfigureResponse {
  dataset: DatasetSummary
  saved: boolean
  /** JSON Schema (draft 2020-12) of one output row. */
  definition: Record<string, unknown>
  preview: SheetOverview
}

export interface ImportResponse {
  dataset: DatasetSummary
  mode: ImportMode
  rows_imported: number
  rows_retained: number
  /** Whether the worksheet had more rows than `row_limit`, so only the first were imported. */
  truncated?: boolean
  row_limit?: number
  num_rows: number
  num_invalid: number
  invalid_rows: unknown[]
  field_spec: FieldSpec[]
  duration_ms: number
}

/** What DELETE /datasets/{id} took away. */
export interface DeleteResponse {
  deleted: string
  /** `current` is the earlier import the collection serves again, if there was one; `removed` when the collection went too. */
  collection: { id: string; name: string; current: string | null; removed: boolean }
  source_removed: boolean
}

export interface DatasetList {
  total: number
  start: number
  limit: number
  datasets: DatasetSummary[]
}

export interface AccountInfo {
  /** `guest`, `registered`, `service`, or `token` when acting through an access token. */
  account: string
  user_ref: string
  /** Who signed in, for a registered account. */
  profile: { provider: string; email: string | null; name: string | null; avatar_uri: string | null } | null
  allowance: Allowance
  /** The ways to sign in this API offers: none when no provider is set up, or outside demo mode. */
  login: { provider: string; url: string }[]
  max_upload_bytes: number
}

export interface Option<T extends string = string> {
  value: T
  label: string
}

/** `GET /mapping/options`: the value lists behind the mapping and filter widgets. */
export interface MappingOptions {
  field_types: (Option<FieldType> & { options?: string[] })[]
  formats: { description: string; examples: Option[] }
  datetime_styles: { value: DateTimeStyle; example: string }[]
  column_names: Option<ColumnNames>[]
  unmapped: Option<Unmapped>[]
  import_modes: Option<ImportMode>[]
  path_syntax: { nested: string; append_to_list: string; patterns: { source: string; target: string; label: string }[] }
  /** How many rows a preview may hold; absent on an API without `?rows=`. */
  preview_rows?: { default: number; max: number; options: number[] }
  filter_ops: (Option<FilterOp> & { value_shape?: 'none' | 'list' | '[low, high]' })[]
}
