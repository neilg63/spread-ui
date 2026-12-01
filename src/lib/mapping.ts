/**
 * The mapping as the widgets edit it (a "draft"), and its translation to and from the
 * mapping document spreadsheet-api accepts.
 *
 * A draft holds one entry per source column, whether or not it has been changed, so that
 * every widget has something to bind to. `compileDraft` writes out only the columns that
 * differ from their defaults, since the API's document lists overrides only. Groups exist
 * only in the draft: a grouped column compiles to a dotted `path` (an object or a plain
 * list) or to a `key` segment tree (a list of objects), as the core library defines them.
 */
import type {
  ColumnInfo,
  ColumnNames,
  DateTimeStyle,
  FieldMapping,
  FieldType,
  FilterNode,
  FilterOp,
  FilterRule,
  KeySegment,
  MappingDoc,
  MappingError,
  PatternMapping,
  SourceOptions,
  Unmapped,
} from '../api/types'
import { matchColumns, parseSource, targetPath } from './patterns'

// ---- Casting ----

/** What a column's cells are read as. `custom` is a format string typed by hand. */
export type CastKind = 'auto' | 'text' | 'integer' | 'number' | 'boolean' | 'datetime' | 'list' | 'custom'
/** `truthy` reads yes/no, y/n, true/false, 1/0; `strict` only true/false and numbers; `custom` two words of the user's own. */
export type BooleanMode = 'truthy' | 'strict' | 'custom'
/** What a date or time column outputs. `time` and `hm` serve a duration as well as a time of day: hours may pass 24. */
export type DateMode = 'date' | 'datetime' | 'simple' | 'time' | 'hm'

export interface CastDraft {
  kind: CastKind
  /** Decimal places for `number` (1 to 8), or null to keep every digit. */
  precision: number | null
  /** `integer`: round to the nearest whole number, where otherwise the decimals are cut off. */
  round: boolean
  booleanMode: BooleanMode
  trueWord: string
  falseWord: string
  dateMode: DateMode
  /** The format code of each item of a `list`. */
  listOf: string
  listSeparator: string
  /** The format string of a `custom` cast. */
  raw: string
}

/** `short` is what a button for the kind says; `note` is the longer account behind it. */
export const CAST_KINDS: { value: CastKind; label: string; short: string; note: string; icon: string }[] = [
  { value: 'auto', label: 'Automatic', short: 'Auto', note: 'Automatic: each cell keeps the type the spreadsheet gives it.', icon: 'auto-fix' },
  { value: 'text', label: 'Text', short: 'Text', note: 'Text: every cell as it is written, numbers and dates included.', icon: 'format-text' },
  { value: 'integer', label: 'Whole number', short: 'Int', note: 'Whole number (integer): decimals are cut off, or rounded if you choose.', icon: 'numeric' },
  { value: 'number', label: 'Decimal number', short: 'Dec', note: 'Decimal number: every digit, or rounded to 1 to 8 places.', icon: 'decimal' },
  { value: 'boolean', label: 'Yes / no', short: 'Bool', note: 'Yes / no (boolean): true or false, read from yes/no words or your own.', icon: 'toggle-switch-outline' },
  { value: 'datetime', label: 'Date or time', short: 'Date or Time', note: 'Date or time: a date, a date and time, or a time of day or a duration (hh:mm:ss or hh:mm), in the style chosen below.', icon: 'calendar-clock' },
  { value: 'list', label: 'List', short: 'List', note: 'List: each cell split into several values.', icon: 'format-list-bulleted' },
  { value: 'custom', label: 'Custom format', short: 'Custom', note: 'Custom format: a spreadsheet-to-json format string typed by hand, such as d3 or hm.', icon: 'code-braces' },
]

export const BOOLEAN_MODES: { value: BooleanMode; label: string; hint: string }[] = [
  { value: 'truthy', label: 'Yes / no words', hint: 'yes, no, y, n, true, false, 1 and 0 are all understood.' },
  { value: 'strict', label: 'Strict', hint: 'Only true / false, 1 / 0 and numbers (1 or more is true). Anything else is null.' },
  { value: 'custom', label: 'My own words', hint: 'One word for true and one for false. Anything else is null.' },
]

export const DATE_MODES: { value: DateMode; label: string; example: string }[] = [
  { value: 'date', label: 'Date only', example: '2026-06-15' },
  { value: 'datetime', label: 'Date and time', example: '2026-06-15T10:17:00.000Z' },
  { value: 'simple', label: 'Date and time, plain', example: '2026-06-15T10:17:00' },
  { value: 'time', label: 'Time or duration, hh:mm:ss', example: '10:17:00, or 36:05:00 for a day and a half' },
  { value: 'hm', label: 'Time or duration, hh:mm', example: '10:17, or 36:05 for a day and a half' },
]

/** What the items of a list can be cast to, as the core library's format codes. */
export const LIST_ITEM_FORMATS: { value: string; label: string }[] = [
  { value: 'auto', label: 'Automatic' },
  { value: 'text', label: 'Text' },
  { value: 'int', label: 'Whole numbers' },
  { value: 'd0', label: 'Whole numbers, rounded' },
  { value: 'float', label: 'Decimal numbers' },
  { value: 'd2', label: 'Decimals, 2 places' },
  { value: 'truthy', label: 'Yes / no' },
  { value: 'date', label: 'Dates' },
]

/** The separators offered by name; any other text can be typed. */
export const LIST_SEPARATORS: { value: string; label: string }[] = [
  { value: ',', label: 'Comma  ,' },
  { value: ';', label: 'Semicolon  ;' },
  { value: '|', label: 'Bar  |' },
  { value: '/', label: 'Slash  /' },
]

/** The separator a column's sample cells use most, if any of the usual ones appears in them. */
export function guessSeparator(samples: unknown[]): string | null {
  const texts = samples.filter((s): s is string => typeof s === 'string')
  let best: string | null = null
  let most = 0
  // Rarer characters first: a list split on ";" may well have commas inside its items.
  for (const separator of [';', '|', ',', '/']) {
    const cells = texts.filter((t) => t.includes(separator)).length
    if (cells > most) {
      best = separator
      most = cells
    }
  }
  return best
}

const ITEM_OF_KIND: Partial<Record<CastKind, string>> = { text: 'text', integer: 'int', number: 'float', boolean: 'truthy', datetime: 'date' }

/** Turns splitting on, keeping what the cells were read as for the items, or off, the other way round. */
export function setSplit(cast: CastDraft, split: boolean, samples: unknown[] = []) {
  if (split === (cast.kind === 'list')) return
  if (split) {
    cast.listOf = ITEM_OF_KIND[cast.kind] ?? 'auto'
    cast.listSeparator = guessSeparator(samples) ?? ','
    cast.kind = 'list'
  } else {
    const kind = (Object.keys(ITEM_OF_KIND) as CastKind[]).find((k) => ITEM_OF_KIND[k] === cast.listOf)
    cast.kind = cast.listOf === 'd2' ? 'number' : (kind ?? 'auto')
  }
}

export function newCast(): CastDraft {
  return { kind: 'auto', precision: null, round: false, booleanMode: 'truthy', trueWord: '', falseWord: '', dateMode: 'date', listOf: 'auto', listSeparator: ',', raw: '' }
}

/** The `type`, `format` and `precision` a cast stands for; empty for `auto`. */
export function castToMapping(cast: CastDraft): Pick<FieldMapping, 'type' | 'format' | 'precision'> {
  switch (cast.kind) {
    case 'auto':
      return {}
    case 'text':
      return { type: 'string' }
    case 'integer':
      // d0 is the library's "no decimal places": the nearest whole number, as an integer
      return cast.round ? { type: 'integer', format: 'd0' } : { type: 'integer' }
    case 'number':
      return cast.precision ? { type: 'number', precision: cast.precision } : { type: 'number' }
    case 'boolean':
      if (cast.booleanMode === 'strict') return { type: 'boolean', format: 'boolean' }
      if (cast.booleanMode === 'custom') return { type: 'boolean', format: `truthy(${cast.trueWord.trim()},${cast.falseWord.trim()})` }
      return { type: 'boolean' }
    case 'datetime':
      switch (cast.dateMode) {
        case 'date':
          return { type: 'date' }
        case 'datetime':
          return { type: 'datetime' }
        case 'simple':
          return { type: 'datetime', format: 'ds' }
        case 'time':
          return { type: 'time' }
        case 'hm':
          return { type: 'time', format: 'hm' }
      }
    // eslint-disable-next-line no-fallthrough
    case 'list': {
      const separator = cast.listSeparator || ','
      return cast.listOf === 'auto' && separator === ',' ? { type: 'array' } : { type: 'array', format: `${cast.listOf}[](${separator})` }
    }
    case 'custom':
      return cast.raw.trim() ? { format: cast.raw.trim() } : {}
  }
}

/** Reads a cast back from a stored mapping. A format it cannot place becomes `custom`. */
export function castFromMapping(type?: FieldType, format?: string, precision?: number): CastDraft {
  const cast = newCast()
  const fmt = (format ?? '').trim()
  if (fmt) {
    const lower = fmt.toLowerCase()
    const list = /^([a-z0-9]*)\[\](?:\((.*)\))?$/i.exec(fmt)
    const truthy = /^tr[a-z]*[(:]\s*([^,()]+),([^,()]+?)\)?$/i.exec(fmt)
    const decimal = /^(?:d|dec|decimal)([1-8])$/.exec(lower)
    if (list) {
      const item = (list[1] || 'auto').toLowerCase()
      if (LIST_ITEM_FORMATS.some((f) => f.value === item)) return { ...cast, kind: 'list', listOf: item, listSeparator: (list[2] ?? ',').replace(/^['"]|['"]$/g, '') || ',' }
    } else if (truthy) return { ...cast, kind: 'boolean', booleanMode: 'custom', trueWord: truthy[1]!.trim(), falseWord: truthy[2]!.trim() }
    else if (decimal) return { ...cast, kind: 'number', precision: Number(decimal[1]) }
    else if (/^(?:d|dec|decimal)0$/.test(lower)) return { ...cast, kind: 'integer', round: true }
    else if (['b', 'bool', 'boolean'].includes(lower)) return { ...cast, kind: 'boolean', booleanMode: 'strict' }
    else if (['tr', 'truthy', 'true'].includes(lower)) return { ...cast, kind: 'boolean', booleanMode: 'truthy' }
    else if (['ds', 'datetimesimple'].includes(lower)) return { ...cast, kind: 'datetime', dateMode: 'simple' }
    else if (lower === 'hm') return { ...cast, kind: 'datetime', dateMode: 'hm' }
    return { ...cast, kind: 'custom', raw: fmt }
  }
  switch (type) {
    case 'string':
      return { ...cast, kind: 'text' }
    case 'integer':
      return { ...cast, kind: 'integer' }
    case 'number':
      if (precision === 0) return { ...cast, kind: 'integer', round: true }
      return { ...cast, kind: 'number', precision: precision ?? null }
    case 'boolean':
      return { ...cast, kind: 'boolean' }
    case 'date':
      return { ...cast, kind: 'datetime', dateMode: 'date' }
    case 'datetime':
      return { ...cast, kind: 'datetime', dateMode: 'datetime' }
    case 'time':
      return { ...cast, kind: 'datetime', dateMode: 'time' }
    case 'array':
      return { ...cast, kind: 'list' }
    default:
      return cast
  }
}

/** Whether a decimal comma means anything to a cast: only where cells are read as decimal numbers. */
export function usesDecimalComma(cast: CastDraft): boolean {
  return cast.kind === 'number' || (cast.kind === 'list' && /^(float|d[1-8])$/.test(cast.listOf))
}

/** A few words for a cast, for a column header. */
export function castLabel(cast: CastDraft): string {
  switch (cast.kind) {
    case 'auto':
      return ''
    case 'text':
      return 'text'
    case 'integer':
      return 'integer'
    case 'number':
      return cast.precision ? `number .${cast.precision}` : 'number'
    case 'boolean':
      return cast.booleanMode === 'custom' ? `${cast.trueWord || '?'} / ${cast.falseWord || '?'}` : 'yes / no'
    case 'datetime':
      return { date: 'date', datetime: 'date-time', simple: 'date-time', time: 'time', hm: 'hh:mm' }[cast.dateMode]
    case 'list':
      return 'list'
    case 'custom':
      return cast.raw || 'custom'
  }
}

// ---- Columns and groups ----

/**
 * How the columns of a group are combined:
 *  - `object`: each column is a key of one nested object, `size: { width, height }`
 *  - `list`: each column's value is appended to one list, `files: [a, b]`
 *  - `records`: each column is an item of a list of objects, `sales: [{ year: 2024, amount }]`
 */
export type GroupKind = 'object' | 'list' | 'records'

export interface GroupDraft {
  id: string
  kind: GroupKind
  /** Where the group lands: one key, or a dotted path to nest it deeper. */
  path: string
  /** `records`: the field of each item that says which column it came from, e.g. `year`. */
  keyField: string
}

export const GROUP_KINDS: { value: GroupKind; label: string; icon: string; blurb: string; example: string }[] = [
  { value: 'object', label: 'Object', icon: 'code-braces', blurb: 'Each column becomes a key of one nested object.', example: '"size": { "width": 4, "height": 2 }' },
  { value: 'list', label: 'List of values', icon: 'code-brackets', blurb: 'Each column adds its value to one list. Blank cells are left out.', example: '"files": ["a.pdf", "b.pdf"]' },
  { value: 'records', label: 'List of objects', icon: 'code-json', blurb: 'Each column becomes an item, labelled by what sets it apart.', example: '"sales": [{ "year": 2024, "amount": 10 }]' },
]

/** Other columns whose cells are joined onto a column's own, under its name. */
export interface JoinDraft {
  on: boolean
  /** `text`: the cells with a separator between them. `datetime`: a date and a time of day as one. */
  mode: 'text' | 'datetime'
  /** The natural keys of the other columns, in the order their cells follow. */
  with: string[]
  separator: string
  /** Give an empty cell its place, so that its separator stays. */
  keepEmpty: boolean
  /** Leave the other columns in the output as fields of their own too. */
  keepSources: boolean
}

/** A cell split into parts that each have a name: `1024x800` as `{ width, height }`. */
export interface PartsDraft {
  on: boolean
  /** The names as typed, with spaces or commas between them. */
  names: string
  separator: string
}

export function newJoin(): JoinDraft {
  return { on: false, mode: 'text', with: [], separator: ' ', keepEmpty: false, keepSources: false }
}

export function newParts(): PartsDraft {
  return { on: false, names: '', separator: ',' }
}

/** The names of a column's parts, as a list. */
export function partNames(parts: PartsDraft): string[] {
  return parts.names.split(/[\s,;]+/).filter(Boolean)
}

/** What goes between joined cells, by name; any other text can be typed. */
export const JOIN_SEPARATORS: { value: string; label: string }[] = [
  { value: ' ', label: 'Space' },
  { value: ', ', label: 'Comma and space' },
  { value: '-', label: 'Hyphen  -' },
  { value: '/', label: 'Slash  /' },
  { value: '', label: 'Nothing' },
]

/** What parts a cell into named pieces, by name; any other text can be typed. */
export const PART_SEPARATORS: { value: string; label: string }[] = [
  { value: ',', label: 'Comma  ,' },
  { value: ' ', label: 'Space' },
  { value: 'x', label: 'x' },
  { value: '-', label: 'Hyphen  -' },
  { value: '/', label: 'Slash  /' },
  { value: ';', label: 'Semicolon  ;' },
  { value: '|', label: 'Bar  |' },
]

export interface ColumnDraft {
  /** The column's natural key, which the mapping refers to it by. */
  source: string
  /** Output path when not in a group; empty keeps the natural key. */
  path: string
  exclude: boolean
  cast: CastDraft
  /** Value for empty cells, as typed; empty for none. */
  defaultValue: string
  /** How genuine date cells of an `auto` column are written; empty follows the sheet. */
  datetime: DateTimeStyle | ''
  /** Whether numbers use a decimal comma; empty follows the sheet. */
  decimalComma: '' | 'yes' | 'no'
  required: boolean
  /** Leave the key out of rows where the cell is empty. */
  omitEmpty: boolean
  filterable: boolean
  sortable: boolean
  searchable: boolean
  description: string
  /** A key segment tree as JSON, typed by hand; it overrides the path and the group. */
  rawKey: string
  /** The group this column belongs to; empty for none. */
  groupId: string
  /** `records` group: the value that labels this column's item, e.g. `2024`. */
  itemId: string
  /** `object` group: this column's key in the object. `records` group: the field its value lands in. */
  leaf: string
  join: JoinDraft
  parts: PartsDraft
}

export function newColumn(source: string): ColumnDraft {
  return {
    source,
    path: '',
    exclude: false,
    cast: newCast(),
    defaultValue: '',
    datetime: '',
    decimalComma: '',
    required: false,
    omitEmpty: false,
    filterable: true,
    sortable: true,
    searchable: false,
    description: '',
    rawKey: '',
    groupId: '',
    itemId: '',
    leaf: '',
    join: newJoin(),
    parts: newParts(),
  }
}

/**
 * The columns joined onto another and not kept as fields of their own, each with the
 * column that takes its cells.
 */
export function joinedColumns(draft: SheetDraft): Map<string, ColumnDraft> {
  const taken = new Map<string, ColumnDraft>()
  for (const column of draft.columns) {
    if (column.exclude || !column.join.on || column.join.keepSources) continue
    for (const other of column.join.with) if (other !== column.source && !taken.has(other)) taken.set(other, column)
  }
  return taken
}

let groupCounter = 0
export function newGroupId(): string {
  groupCounter += 1
  return `g${Date.now().toString(36)}${groupCounter}`
}

export function isIdentifier(name: string): boolean {
  return /^[A-Za-z0-9_]+$/.test(name)
}

/** What is wrong with an output path such as `price`, `size.width` or `tags[]`; null when fine. */
export function pathProblem(path: string, allowList = true): string | null {
  const parts = path.split('.').map((p) => p.trim())
  for (const [i, part] of parts.entries()) {
    const isList = part.endsWith('[]')
    const name = isList ? part.slice(0, -2) : part
    if (!name) return 'A path cannot have an empty part.'
    if (isList && (!allowList || i !== parts.length - 1)) return allowList ? 'Only the last part can end in [].' : 'Leave out the [] here.'
    if (!isIdentifier(name)) return `"${name}" must use only letters, digits and underscores.`
  }
  return null
}

/** A number where the text is one, so that `2024` labels an item as a number and not as "2024". */
function asIdentifier(text: string): string | number {
  return /^-?\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : text
}

/** The key a grouped column takes when none was typed. */
export function defaultLeaf(column: ColumnDraft, group: GroupDraft): string {
  return group.kind === 'records' ? 'value' : column.source
}

/** Where one column's value lands: a `path`, a `key` tree, or neither for the natural key. */
export function columnPlacement(column: ColumnDraft, groups: GroupDraft[]): { path?: string; key?: KeySegment; problem?: string } {
  if (column.rawKey.trim()) {
    try {
      return { key: JSON.parse(column.rawKey) as KeySegment }
    } catch {
      return { problem: 'The key segment is not valid JSON.' }
    }
  }
  const group = column.groupId ? groups.find((g) => g.id === column.groupId) : undefined
  if (group) {
    const base = group.path.trim()
    const leaf = column.leaf.trim() || defaultLeaf(column, group)
    if (group.kind === 'object') return { path: `${base}.${leaf}` }
    if (group.kind === 'list') return { path: `${base}[]` }
    const parents = base.split('.')
    const container = parents.pop() ?? base
    let key: KeySegment = { type: 'array', container, identifier: asIdentifier(column.itemId.trim() || column.source), key_field: group.keyField.trim() || 'key', next: leaf }
    for (const parent of parents.reverse()) key = { type: 'object', key: parent, next: key }
    return { key }
  }
  const path = column.path.trim()
  return path && path !== column.source ? { path } : {}
}

/** Where a column lands, in a form short enough for its header: `price.amount`, `tags[]`, `sales[2024].amount`. */
export function columnTarget(column: ColumnDraft, groups: GroupDraft[]): string {
  if (column.rawKey.trim()) return 'custom key'
  const group = column.groupId ? groups.find((g) => g.id === column.groupId) : undefined
  if (group?.kind === 'records') return `${group.path}[${column.itemId.trim() || column.source}].${column.leaf.trim() || 'value'}`
  return columnPlacement(column, groups).path ?? column.source
}

/**
 * The output path a column can be named by in the primary key: `sku`, `product.code`.
 * Null when it cannot be part of one: left out, placed by a hand-written key, or in a
 * list, where a row has several of its values or none.
 */
export function keyPath(column: ColumnDraft, groups: GroupDraft[]): string | null {
  // named parts make an object of the cell, which cannot identify a row
  if (column.exclude || column.rawKey.trim() || (column.parts.on && partNames(column.parts).length)) return null
  const target = columnTarget(column, groups)
  return target.includes('[') ? null : target
}

/**
 * Which setting holds a column's name, if it has one that can simply be typed: the output
 * name of a column on its own, or its key in an object group. A column in a list has no
 * name of its own, and the others are placed by more than one value.
 */
export function nameField(column: ColumnDraft, groups: GroupDraft[]): 'path' | 'leaf' | null {
  if (column.exclude || column.rawKey.trim()) return null
  const group = column.groupId ? groups.find((g) => g.id === column.groupId) : undefined
  return !group ? 'path' : group.kind === 'object' ? 'leaf' : null
}

/** A default value as the API wants it: a number or boolean where the text is one and the cast allows it. */
export function parseDefault(text: string, cast: CastDraft): string | number | boolean | undefined {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  if (cast.kind === 'text') return text
  const numeric = /^-?\d+(\.\d+)?$/.test(trimmed)
  if (numeric && ['auto', 'integer', 'number', 'custom'].includes(cast.kind)) return Number(trimmed)
  if (/^(true|false)$/i.test(trimmed) && ['auto', 'boolean', 'custom'].includes(cast.kind)) return trimmed.toLowerCase() === 'true'
  return text
}

/** The mapping entry for one column, or null when it keeps every default. */
export function columnToField(column: ColumnDraft, groups: GroupDraft[]): FieldMapping | null {
  if (column.exclude) return { source: column.source, exclude: true }
  const field: FieldMapping = { source: column.source }
  const placement = columnPlacement(column, groups)
  if (placement.key !== undefined) field.key = placement.key
  else if (placement.path) field.path = placement.path
  Object.assign(field, castToMapping(column.cast))
  const fallback = parseDefault(column.defaultValue, column.cast)
  if (fallback !== undefined) field.default = fallback
  // The library applies a column's date style only where the cells are left as they are.
  if (column.datetime && column.cast.kind === 'auto') field.datetime = column.datetime
  if (column.decimalComma && usesDecimalComma(column.cast)) field.decimal_comma = column.decimalComma === 'yes'
  if (column.required) field.required = true
  if (column.omitEmpty) field.omit_empty = true
  if (!column.filterable) field.filterable = false
  if (!column.sortable) field.sortable = false
  if (column.searchable) field.searchable = true
  if (column.description.trim()) field.description = column.description.trim()
  const names = partNames(column.parts)
  if (column.join.on && column.join.with.length) {
    const join = column.join
    field.join = { with: join.mode === 'datetime' ? join.with.slice(0, 1) : [...join.with] }
    if (join.mode === 'datetime') field.join.mode = 'datetime'
    else {
      if (join.separator !== ' ') field.join.separator = join.separator
      if (join.keepEmpty) field.join.keep_empty = true
    }
    if (join.keepSources) field.join.keep_sources = true
  } else if (column.parts.on && names.length) {
    field.parts = { names }
    if (column.parts.separator && column.parts.separator !== ',') field.parts.separator = column.parts.separator
  }
  return Object.keys(field).length === 1 ? null : field
}

/** Whether a column has been changed from its defaults in any way. */
export function isCustomised(column: ColumnDraft, groups: GroupDraft[]): boolean {
  return columnToField(column, groups) !== null
}

// ---- Patterns ----

export interface PatternDraft {
  source: string
  target: string
  cast: CastDraft
  /** Leave the matching columns out of the output; the target is then unused. */
  exclude: boolean
}

// ---- Filters ----

/** `rules`: a flat list from the builder. `text`: spread-cli's syntax. `json`: a rule tree typed by hand. */
export type FilterMode = 'rules' | 'text' | 'json'

export interface FilterRuleDraft {
  field: string
  op: FilterOp
  value: string
  /** The upper bound of `between` and `not_between`. */
  value2: string
  caseSensitive: boolean
}

export interface FilterDraft {
  mode: FilterMode
  combine: 'all' | 'any'
  rules: FilterRuleDraft[]
  text: string
  json: string
}

/** What kind of value an operator takes. */
export type ValueShape = 'none' | 'one' | 'pair' | 'list'

export const FILTER_OPS: { value: FilterOp; label: string; shape: ValueShape; textOnly?: boolean }[] = [
  { value: 'eq', label: 'equals', shape: 'one' },
  { value: 'ne', label: 'does not equal', shape: 'one' },
  { value: 'gt', label: 'greater than', shape: 'one' },
  { value: 'gte', label: 'at least', shape: 'one' },
  { value: 'lt', label: 'less than', shape: 'one' },
  { value: 'lte', label: 'at most', shape: 'one' },
  { value: 'between', label: 'between', shape: 'pair' },
  { value: 'not_between', label: 'not between', shape: 'pair' },
  { value: 'starts_with', label: 'starts with', shape: 'one', textOnly: true },
  { value: 'ends_with', label: 'ends with', shape: 'one', textOnly: true },
  { value: 'contains', label: 'contains', shape: 'one', textOnly: true },
  { value: 'in', label: 'is one of', shape: 'list' },
  { value: 'not_in', label: 'is none of', shape: 'list' },
  { value: 'any', label: 'list includes any of', shape: 'list' },
  { value: 'not_empty', label: 'has a value', shape: 'none' },
  { value: 'empty', label: 'is empty', shape: 'none' },
]

export function newFilterRule(field = ''): FilterRuleDraft {
  return { field, op: 'eq', value: '', value2: '', caseSensitive: false }
}

function newFilter(): FilterDraft {
  return { mode: 'rules', combine: 'all', rules: [], text: '', json: '' }
}

/** A typed value as JSON: a number or boolean unless the field holds text. */
function coerce(text: string, fieldType: string | undefined): unknown {
  const trimmed = text.trim()
  if (fieldType === 'string' || fieldType === 'date' || fieldType === 'datetime') return trimmed
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed)
  if (/^(true|false)$/i.test(trimmed)) return trimmed.toLowerCase() === 'true'
  return trimmed
}

function ruleToNode(rule: FilterRuleDraft, fieldTypes: Record<string, string>): FilterRule {
  const op = FILTER_OPS.find((o) => o.value === rule.op)
  const type = fieldTypes[rule.field]
  const node: FilterRule = { field: rule.field.trim(), op: rule.op }
  if (op?.shape === 'one') node.value = op.textOnly ? rule.value : coerce(rule.value, type)
  else if (op?.shape === 'pair') node.value = [coerce(rule.value, type), coerce(rule.value2, type)]
  else if (op?.shape === 'list')
    node.value = rule.value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => coerce(item, type === 'array' ? undefined : type))
  if (rule.caseSensitive) node.case_sensitive = true
  return node
}

function show(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function isRule(node: unknown): node is FilterRule {
  return !!node && typeof node === 'object' && 'field' in node && 'op' in node
}

function filterFromDoc(filter: MappingDoc['filter']): FilterDraft {
  const draft = newFilter()
  if (!filter) return draft
  if (typeof filter === 'string') return { ...draft, mode: 'text', text: filter }
  const combine = 'all' in filter ? 'all' : 'any' in filter ? 'any' : null
  const children = combine ? (filter as Record<string, FilterNode[]>)[combine] : null
  if (combine && children?.every(isRule)) {
    const rules = (children as FilterRule[]).map((rule) => {
      const pair = Array.isArray(rule.value) && (rule.op === 'between' || rule.op === 'not_between')
      return {
        field: rule.field,
        op: rule.op,
        value: pair ? show((rule.value as unknown[])[0]) : Array.isArray(rule.value) ? rule.value.join(', ') : show(rule.value),
        value2: pair ? show((rule.value as unknown[])[1]) : '',
        caseSensitive: !!rule.case_sensitive,
      }
    })
    return { ...draft, combine, rules }
  }
  return { ...draft, mode: 'json', json: JSON.stringify(filter, null, 2) }
}

// ---- The whole sheet ----

export interface SourceDraft {
  /** 1-based header row; null to let the API find it. */
  headerRow: number | null
  /** How many rows make up the header, for merged headers; null for one. */
  headerRows: number | null
  /** 1-based first data row; null for the row after the header. */
  dataStart: number | null
  noHeader: boolean
  columnNames: ColumnNames
  decimalComma: boolean
  datetime: DateTimeStyle
  maxRows: number | null
}

export interface SheetDraft {
  source: SourceDraft
  title: string
  description: string
  collection: string
  primaryKey: string[]
  excludePaths: string[]
  omitNulls: boolean
  unmapped: Unmapped
  columns: ColumnDraft[]
  groups: GroupDraft[]
  patterns: PatternDraft[]
  filter: FilterDraft
}

function positive(value: number | null | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.floor(value) : undefined
}

function sourceToDoc(source: SourceDraft): SourceOptions {
  const out: SourceOptions = {}
  if (!source.noHeader) {
    const headerRow = positive(source.headerRow)
    if (headerRow) out.header_row = headerRow
    const headerRows = positive(source.headerRows)
    if (headerRows && headerRows > 1) out.header_rows = headerRows
  } else out.no_header = true
  const dataStart = positive(source.dataStart)
  if (dataStart) out.data_start = dataStart
  if (source.columnNames !== 'header') out.column_names = source.columnNames
  if (source.decimalComma) out.decimal_comma = true
  if (source.datetime !== 'full') out.datetime = source.datetime
  const maxRows = positive(source.maxRows)
  if (maxRows) out.max_rows = maxRows
  return out
}

/** The part of a mapping that only says how the sheet is read: the columns come back unmapped. */
export function sourceDoc(draft: SheetDraft): MappingDoc {
  return { source: sourceToDoc(draft.source) }
}

export interface Compiled {
  doc: MappingDoc
  /** The source column of each entry of `doc.fields`, to trace an API error back to its column. */
  fieldSources: string[]
  /** Problems found here, before anything is sent. */
  problems: MappingError[]
}

export interface CompileOptions {
  /** Whether the caller's plan allows more than the `source` options. */
  customise: boolean
  /** Whether the caller's plan allows primary keys. */
  links: boolean
  /** The type of each output path, to decide whether a filter value is a number or text. */
  fieldTypes?: Record<string, string>
}

/** The mapping document for a draft, listing only what differs from the defaults. */
export function compileDraft(draft: SheetDraft, options: CompileOptions): Compiled {
  const doc: MappingDoc = { source: sourceToDoc(draft.source) }
  const fieldSources: string[] = []
  const problems: MappingError[] = []
  if (!options.customise) return { doc, fieldSources, problems }

  if (draft.title.trim()) doc.title = draft.title.trim()
  if (draft.description.trim()) doc.description = draft.description.trim()
  if (draft.collection.trim()) doc.collection = draft.collection.trim()
  if (options.links && draft.primaryKey.length) doc.primary_key = [...draft.primaryKey]

  const fields: FieldMapping[] = []
  for (const column of draft.columns) {
    const placement = columnPlacement(column, draft.groups)
    if (placement.problem && !column.exclude) problems.push({ path: `column:${column.source}`, message: placement.problem })
    const field = columnToField(column, draft.groups)
    if (field) {
      fields.push(field)
      fieldSources.push(column.source)
    }
  }
  if (fields.length) doc.fields = fields

  const excluded = draft.patterns.filter((p) => p.exclude && p.source.trim()).map((p) => p.source.trim())
  if (excluded.length) doc.exclude = excluded

  const patterns: PatternMapping[] = draft.patterns
    .filter((p) => !p.exclude && (p.source.trim() || p.target.trim()))
    .map((p) => {
      const { type, format } = castToMapping(p.cast)
      return { source: p.source.trim(), target: p.target.trim(), ...(type ? { type } : {}), ...(format ? { format } : {}) }
    })
  if (patterns.length) doc.patterns = patterns

  const excludePaths = draft.excludePaths.map((p) => p.trim()).filter(Boolean)
  if (excludePaths.length) doc.exclude_paths = excludePaths

  const filter = draft.filter
  if (filter.mode === 'text' && filter.text.trim()) doc.filter = filter.text.trim()
  else if (filter.mode === 'json' && filter.json.trim()) {
    try {
      doc.filter = JSON.parse(filter.json) as FilterNode
    } catch {
      problems.push({ path: 'filter', message: 'The filter is not valid JSON.' })
    }
  } else if (filter.mode === 'rules') {
    const rules = filter.rules.filter((rule) => rule.field.trim()).map((rule) => ruleToNode(rule, options.fieldTypes ?? {}))
    if (rules.length) doc.filter = filter.combine === 'all' ? { all: rules } : { any: rules }
  }

  if (draft.omitNulls) doc.omit_nulls = true
  if (draft.unmapped === 'drop') doc.unmapped = 'drop'
  return { doc, fieldSources, problems }
}

/** Finds the column a mapping refers to: by natural key, header text, letter (`D`) or number (`4`, `c04`). */
export function resolveSource(source: string, columns: ColumnInfo[]): ColumnInfo | undefined {
  const trimmed = source.trim()
  const lower = trimmed.toLowerCase()
  const snake = lower.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  const numbered = /^c?(\d+)$/i.exec(trimmed)
  return (
    columns.find((c) => c.key.toLowerCase() === lower) ??
    columns.find((c) => c.key === snake) ??
    (/^[a-z]{1,3}$/i.test(trimmed) ? columns.find((c) => c.letter.toLowerCase() === lower) : undefined) ??
    (numbered ? columns.find((c) => c.index === Number(numbered[1])) : undefined)
  )
}

/**
 * Reads a key tree as a column's place in a list of objects, when it has the shape
 * `columnPlacement` writes for one: objects, then an array whose value is a plain field.
 */
function recordPlacement(key: KeySegment): { path: string; keyField: string; itemId: string; leaf: string } | null {
  const parents: string[] = []
  let segment = key
  while (typeof segment === 'object' && segment.type === 'object') {
    parents.push(segment.key)
    segment = segment.next
  }
  if (typeof segment !== 'object' || segment.type !== 'array') return null
  const leaf = typeof segment.next === 'string' ? segment.next : segment.next.type === 'simple' ? segment.next.key : null
  if (leaf === null) return null
  return { path: [...parents, segment.container].join('.'), keyField: segment.key_field, itemId: String(segment.identifier), leaf }
}

/** A draft for a sheet, from the mapping the API holds for it (new, or reused from an earlier upload). */
export function draftFromMapping(doc: MappingDoc, columns: ColumnInfo[]): SheetDraft {
  const src = doc.source ?? {}
  const draft: SheetDraft = {
    source: {
      headerRow: src.header_row ?? null,
      headerRows: src.header_rows ?? null,
      dataStart: src.data_start ?? null,
      noHeader: !!src.no_header,
      columnNames: src.column_names ?? 'header',
      decimalComma: !!src.decimal_comma,
      datetime: src.datetime ?? 'full',
      maxRows: src.max_rows ?? null,
    },
    title: doc.title ?? '',
    description: doc.description ?? '',
    collection: doc.collection ?? '',
    primaryKey: [...(doc.primary_key ?? [])],
    excludePaths: [...(doc.exclude_paths ?? [])],
    omitNulls: !!doc.omit_nulls,
    unmapped: doc.unmapped ?? 'keep',
    columns: columns.map((c) => newColumn(c.key)),
    groups: [],
    patterns: (doc.patterns ?? []).map((p) => ({ source: p.source, target: p.target, cast: castFromMapping(p.type, p.format), exclude: false })),
    filter: filterFromDoc(doc.filter),
  }
  const byKey = new Map(draft.columns.map((c) => [c.source, c]))
  for (const field of doc.fields ?? []) {
    const column = byKey.get(resolveSource(field.source, columns)?.key ?? '')
    if (!column) continue
    column.exclude = !!field.exclude
    column.path = field.path ?? ''
    column.rawKey = field.key === undefined ? '' : JSON.stringify(field.key)
    const record = field.key === undefined ? null : recordPlacement(field.key)
    if (record) {
      // A key tree this app could have written is shown as the group it came from.
      let group = draft.groups.find((g) => g.kind === 'records' && g.path === record.path && g.keyField === record.keyField)
      if (!group) draft.groups.push((group = { id: newGroupId(), kind: 'records', path: record.path, keyField: record.keyField }))
      Object.assign(column, { rawKey: '', groupId: group.id, itemId: record.itemId, leaf: record.leaf })
    }
    column.cast = castFromMapping(field.type, field.format, field.precision)
    column.defaultValue = field.default === undefined ? '' : String(field.default)
    column.datetime = field.datetime ?? ''
    column.decimalComma = field.decimal_comma === undefined ? '' : field.decimal_comma ? 'yes' : 'no'
    column.required = !!field.required
    column.omitEmpty = !!field.omit_empty
    column.filterable = field.filterable ?? true
    column.sortable = field.sortable ?? true
    column.searchable = !!field.searchable
    column.description = field.description ?? ''
    if (field.join) {
      const others = field.join.with.map((other) => resolveSource(other, columns)?.key).filter((key): key is string => !!key && key !== column.source)
      column.join = { on: true, mode: field.join.mode ?? 'text', with: others, separator: field.join.separator ?? ' ', keepEmpty: !!field.join.keep_empty, keepSources: !!field.join.keep_sources }
    }
    if (field.parts) column.parts = { on: true, names: field.parts.names.join(' '), separator: field.parts.separator ?? ',' }
  }
  // The document's own exclude list (names, or start..end ranges) becomes per-column switches, and its patterns rules.
  for (const entry of doc.exclude ?? []) {
    // A pattern stays a rule, so that it also takes columns a later file adds.
    if (parseSource(entry)) {
      draft.patterns.push({ source: entry, target: '', cast: newCast(), exclude: true })
      continue
    }
    const [start, end] = entry.split('..')
    const from = resolveSource(start ?? '', columns)
    const to = end === undefined ? from : resolveSource(end, columns)
    if (!from || !to) continue
    for (const info of columns) if (info.index >= from.index && info.index <= to.index) byKey.get(info.key)!.exclude = true
  }
  return draft
}

/**
 * Brings a draft's columns in step with the sheet's, after a change to how it is read
 * (another header row, say) renamed them: settings are kept for columns that still exist.
 */
export function syncColumns(draft: SheetDraft, columns: ColumnInfo[]) {
  const existing = new Map(draft.columns.map((c) => [c.source, c]))
  draft.columns = columns.map((c) => existing.get(c.key) ?? newColumn(c.key))
  // a join lets go of columns the sheet no longer has
  for (const column of draft.columns) column.join.with = column.join.with.filter((other) => columns.some((c) => c.key === other))
  draft.groups = draft.groups.filter((group) => draft.columns.some((c) => c.groupId === group.id))
}

/**
 * A starting point for grouping columns: what their names share becomes the group's name,
 * and the rest of each name its key in the group. `sales_2024`, `sales_2025` → `sales`
 * with `2024` and `2025`.
 */
export function suggestGroup(keys: string[]): { path: string; rest: Record<string, string> } {
  const split = keys.map((key) => key.split('_'))
  let shared = 0
  while (split.every((parts) => parts.length > shared + 1 && parts[shared] === split[0]![shared])) shared += 1
  const path = shared ? split[0]!.slice(0, shared).join('_') : 'group'
  const rest: Record<string, string> = {}
  for (const [i, key] of keys.entries()) rest[key] = shared ? split[i]!.slice(shared).join('_') : key
  return { path, rest }
}

/** Adds a group holding `sources`, with names suggested from what the columns share. */
export function addGroup(draft: SheetDraft, kind: GroupKind, sources: string[]): GroupDraft {
  const { path, rest } = suggestGroup(sources)
  const taken = new Set(draft.groups.map((g) => g.path))
  let unique = path
  for (let n = 2; taken.has(unique); n += 1) unique = `${path}_${n}`
  const group: GroupDraft = { id: newGroupId(), kind, path: unique, keyField: 'key' }
  draft.groups.push(group)
  for (const source of sources) setGroup(draft, source, group.id, rest[source])
  // A shared run of years or numbers is the usual reason for a list of objects.
  if (kind === 'records' && sources.length && sources.every((s) => /^\d{4}$/.test(rest[s] ?? ''))) group.keyField = 'year'
  return group
}

/** Moves a column into a group (or out of any, with an empty id), resetting its place in it. */
export function setGroup(draft: SheetDraft, source: string, groupId: string, rest?: string) {
  const column = draft.columns.find((c) => c.source === source)
  if (!column) return
  const group = draft.groups.find((g) => g.id === groupId)
  column.groupId = group ? group.id : ''
  column.exclude = group ? false : column.exclude
  column.itemId = group?.kind === 'records' ? (rest ?? source) : ''
  column.leaf = group?.kind === 'object' ? (rest ?? source) : ''
}

/** Changes how a group combines its columns, carrying each column's name across. */
export function setGroupKind(draft: SheetDraft, group: GroupDraft, kind: GroupKind) {
  const before = group.kind
  group.kind = kind
  for (const column of draft.columns) {
    if (column.groupId !== group.id) continue
    const name = before === 'object' ? column.leaf : before === 'records' ? column.itemId : ''
    column.leaf = kind === 'object' ? name || column.source : ''
    column.itemId = kind === 'records' ? name || column.source : ''
  }
}

export function removeGroup(draft: SheetDraft, groupId: string) {
  for (const column of draft.columns) {
    if (column.groupId === groupId) Object.assign(column, { groupId: '', itemId: '', leaf: '' })
  }
  draft.groups = draft.groups.filter((g) => g.id !== groupId)
}

/** What a pattern rule does with one column. */
export interface RulePlacement {
  /** The rule's place in `draft.patterns`. */
  index: number
  source: string
  target: string
  /** Where the column's value lands: `food.group`, `filenames[]`, `sales[de].value`. Empty when left out. */
  path: string
  exclude: boolean
}

/**
 * The columns pattern rules take, and what each rule does with them. A column with
 * settings of its own is not among them: those settings place it, and the rules pass it
 * by. Rules that place columns come before rules that leave them out, and the first to
 * match a column has it, as in the API.
 */
export function rulePlacements(draft: SheetDraft): Map<string, RulePlacement> {
  const free = draft.columns.filter((c) => !isCustomised(c, draft.groups)).map((c) => c.source)
  const placed = new Map<string, RulePlacement>()
  for (const exclude of [false, true]) {
    for (const [index, pattern] of draft.patterns.entries()) {
      const parts = pattern.exclude === exclude ? parseSource(pattern.source) : null
      if (!parts) continue
      for (const match of matchColumns(parts, free)) {
        if (placed.has(match.column)) continue
        const path = exclude ? '' : targetPath(pattern.target, match)
        if (path !== null) placed.set(match.column, { index, source: pattern.source.trim(), target: pattern.target.trim(), path, exclude })
      }
    }
  }
  return placed
}

/** Leaves columns out of the output, or puts them back. */
export function setExcluded(draft: SheetDraft, sources: string[], exclude: boolean) {
  for (const column of draft.columns) if (sources.includes(column.source)) column.exclude = exclude
}
