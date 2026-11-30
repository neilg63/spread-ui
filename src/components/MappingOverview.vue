<script setup lang="ts">
import { computed } from 'vue'
import type { FilterNode, MappingDoc } from '../api/types'
import { castText as cast, DATE_STYLES } from '../lib/overview'

/**
 * The parts of the mapping document that are not about one column, laid out to be read:
 * as `terms`, how the sheet is read and what applies to all of it; as `patterns`, a table
 * of its pattern rules. Only what the document holds, which is what differs from the
 * defaults; nothing is drawn for a part it does not hold. What the mapping does to each
 * column is shown with the column's property, by SchemaOverview.
 */
const props = defineProps<{ doc: MappingDoc; part: 'terms' | 'patterns' }>()

const COLUMN_NAMES: Record<string, string> = {
  header: 'From the header row',
  header_numbered: 'From the header row, numbered where repeated',
  a1: 'Spreadsheet letters: A, B, C',
  numbered: 'Numbered: column_1, column_2',
}
const OPS: Record<string, string> = {
  eq: '=', ne: '≠', gt: '>', gte: '≥', lt: '<', lte: '≤', between: 'between', not_between: 'not between', starts_with: 'starts with',
  ends_with: 'ends with', contains: 'contains', in: 'is one of', not_in: 'is none of', any: 'has any value', not_empty: 'is not empty',
}

/** A filter as a sentence: `price > 5 and (region = "north" or region = "south")`. */
function filterText(node: FilterNode | string, nested = false): string {
  if (typeof node === 'string') return node
  const wrap = (text: string, several: boolean) => (nested && several ? `(${text})` : text)
  if ('all' in node) return wrap(node.all.map((n) => filterText(n, true)).join(' and '), node.all.length > 1)
  if ('any' in node) return wrap(node.any.map((n) => filterText(n, true)).join(' or '), node.any.length > 1)
  if ('not' in node) return `not ${filterText(node.not, true)}`
  const value = node.value === undefined ? '' : ` ${Array.isArray(node.value) ? node.value.map((v) => JSON.stringify(v)).join(', ') : JSON.stringify(node.value)}`
  return `${node.field} ${OPS[node.op] ?? node.op}${value}${node.case_sensitive ? ' (case matters)' : ''}`
}

const terms = computed(() => {
  const doc = props.doc
  const source = doc.source ?? {}
  const list: { term: string; value: string; code?: boolean }[] = []
  const add = (term: string, value: string | undefined | false, code = false) => value && list.push({ term, value, code })
  add('Collection', doc.collection, true)
  add('Title', doc.title)
  add('Description', doc.description)
  add('Header', source.no_header ? 'None: the first row is data' : source.header_row !== undefined && `Row ${source.header_row}${(source.header_rows ?? 1) > 1 ? `, over ${source.header_rows} rows` : ''}`)
  if (!source.no_header && source.header_row === undefined && (source.header_rows ?? 1) > 1) add('Header', `Over ${source.header_rows} rows`)
  add('First data row', source.data_start !== undefined && `Row ${source.data_start}`)
  add('Column names', source.column_names && (COLUMN_NAMES[source.column_names] ?? source.column_names))
  add('Decimal comma', source.decimal_comma !== undefined && (source.decimal_comma ? 'Yes: 1,5 is one and a half' : 'No'))
  add('Dates and times', source.datetime && (DATE_STYLES[source.datetime] ?? source.datetime))
  add('Rows read', source.max_rows !== undefined && `The first ${source.max_rows.toLocaleString()}`)
  add('Primary key', doc.primary_key?.length ? doc.primary_key.join(' + ') : undefined, true)
  add('Other columns', doc.unmapped && (doc.unmapped === 'drop' ? 'Left out unless listed below' : 'Kept as they are'))
  add('Empty values', doc.omit_nulls !== undefined && (doc.omit_nulls ? 'Left out of each row' : 'Kept as null'))
  add('Columns left out', doc.exclude?.length ? doc.exclude.join(', ') : undefined, true)
  add('Paths left out', doc.exclude_paths?.length ? doc.exclude_paths.join(', ') : undefined, true)
  add('Rows kept', doc.filter ? filterText(doc.filter) : undefined, true)
  return list
})

const patterns = computed(() => props.doc.patterns ?? [])
</script>

<template>
  <div v-if="part === 'terms' && terms.length" class="overview">
    <h4 class="overview-heading">Sheet</h4>
    <dl class="overview-terms">
      <template v-for="t in terms" :key="t.term">
        <dt>{{ t.term }}</dt>
        <dd><code v-if="t.code">{{ t.value }}</code><template v-else>{{ t.value }}</template></dd>
      </template>
    </dl>
  </div>

  <div v-else-if="part === 'patterns' && patterns.length" class="overview">
    <h4 class="overview-heading">Pattern rules <span class="overview-count">{{ patterns.length }}</span></h4>
    <div class="overview-scroll">
      <table class="overview-table table is-narrow is-fullwidth">
        <thead>
          <tr><th scope="col">Columns named</th><th scope="col">Go to</th><th scope="col">Read as</th></tr>
        </thead>
        <tbody>
          <tr v-for="(p, i) in patterns" :key="i">
            <th scope="row"><code>{{ p.source }}</code></th>
            <td><code>{{ p.target }}</code></td>
            <td>{{ cast(p) || 'as detected' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
