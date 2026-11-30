<script setup lang="ts">
import { computed } from 'vue'
import type { FieldMapping, FieldSpec, MappingDoc } from '../api/types'
import { castText } from '../lib/overview'

/**
 * The schema of one output row and the columns behind it, as one table: each property by
 * its path, with its type, the column it comes from and what the mapping does to that
 * column, and how the endpoint can query it. Columns left out of the output come last.
 * Read from the JSON Schema the API made, its field list and the mapping document.
 */
const props = defineProps<{ definition: Record<string, unknown> | null; fieldSpec: FieldSpec[]; doc: MappingDoc }>()

interface Property {
  path: string
  depth: number
  name: string
  type: string
  source: string
  required: boolean
  default?: unknown
  description: string
  spec?: FieldSpec
  /** What the mapping says of the property's column, if anything. */
  field?: FieldMapping
}

type Node = { type?: string; format?: string; properties?: Record<string, Node>; required?: string[]; x_source?: string; default?: unknown; description?: string }

const primaryKey = computed(() => props.doc.primary_key ?? [])

const properties = computed<Property[]>(() => {
  const specs = new Map(props.fieldSpec.map((s) => [s.path, s]))
  const fields = new Map((props.doc.fields ?? []).map((f) => [f.source, f]))
  const root = props.definition as Node | null
  // before the API has sent a schema: the field list alone
  if (!root?.properties) {
    return props.fieldSpec.map((s) => ({ path: s.path, depth: s.path.split('.').length - 1, name: s.path.split('.').pop()!, type: s.type, source: '', required: s.required, description: '', spec: s }))
  }
  const out: Property[] = []
  const walk = (node: Node, prefix: string, depth: number) => {
    for (const [name, child] of Object.entries(node.properties ?? {})) {
      const path = prefix ? `${prefix}.${name}` : name
      const spec = specs.get(path)
      out.push({
        path,
        depth,
        name,
        type: child.format ? `${child.type} (${child.format})` : (spec?.type ?? child.type ?? ''),
        source: child.x_source ?? '',
        required: node.required?.includes(name) ?? false,
        default: child.default,
        description: child.description ?? '',
        spec,
        field: child.x_source ? fields.get(child.x_source) : undefined,
      })
      walk(child, path, depth + 1)
    }
  }
  walk(root, '', 0)
  return out
})

/** Columns the mapping leaves out: no property, but part of the picture. */
const leftOut = computed(() => [...(props.doc.fields ?? []).filter((f) => f.exclude).map((f) => f.source), ...(props.doc.exclude ?? [])])

function readAs(p: Property): string {
  return p.field ? castText(p.field) : ''
}
function options(p: Property): string[] {
  const out: string[] = []
  if (p.field?.omit_empty) out.push('skipped if empty')
  if (p.field?.decimal_comma) out.push('decimal comma')
  return out
}
const anyReadAs = computed(() => properties.value.some((p) => readAs(p)))
const anyOptions = computed(() => properties.value.some((p) => options(p).length))
const anySource = computed(() => leftOut.value.length > 0 || properties.value.some((p) => p.source))
const anyDefault = computed(() => properties.value.some((p) => p.default !== undefined))
const anyDescription = computed(() => properties.value.some((p) => p.description))
</script>

<template>
  <div class="overview">
    <p v-if="!properties.length" class="overview-empty">No properties yet: the schema is made with the first preview.</p>

    <h4 v-if="properties.length" class="overview-heading">Properties <span class="overview-count">{{ properties.length }}</span></h4>
    <div v-if="properties.length" class="overview-scroll">
      <table class="overview-table table is-narrow is-fullwidth">
        <thead>
          <tr>
            <th scope="col">Property</th><th scope="col">Type</th><th v-if="anySource" scope="col">From column</th><th v-if="anyReadAs" scope="col">Read as</th><th scope="col">Required</th>
            <th scope="col" title="Can be used in ?filter=">Filter</th><th scope="col" title="Can be used in ?sort=">Sort</th><th scope="col" title="Found by ?q=">Search</th>
            <th v-if="anyDefault" scope="col">Default</th><th v-if="anyOptions" scope="col">Options</th><th v-if="anyDescription" scope="col">Description</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in properties" :key="p.path" :class="{ 'is-key': primaryKey.includes(p.path) }">
            <th scope="row" :title="p.path" :style="{ paddingLeft: `${0.6 + p.depth * 1.1}rem` }">
              <code>{{ p.name }}</code><i v-if="primaryKey.includes(p.path)" class="mdi mdi-key-variant overview-key" title="Part of the primary key" />
            </th>
            <td>{{ p.type }}</td>
            <td v-if="anySource"><code v-if="p.source" :class="{ 'overview-renamed': p.source !== p.name }">{{ p.source }}</code></td>
            <td v-if="anyReadAs">{{ readAs(p) }}</td>
            <td><i v-if="p.required" class="mdi mdi-check" aria-label="Yes" /></td>
            <td><i v-if="p.spec?.filterable" class="mdi mdi-check" aria-label="Yes" /></td>
            <td><i v-if="p.spec?.sortable" class="mdi mdi-check" aria-label="Yes" /></td>
            <td><i v-if="p.spec?.searchable" class="mdi mdi-check" aria-label="Yes" /></td>
            <td v-if="anyDefault"><code v-if="p.default !== undefined">{{ typeof p.default === 'string' ? p.default : JSON.stringify(p.default) }}</code></td>
            <td v-if="anyOptions"><span v-for="o in options(p)" :key="o" class="overview-flag">{{ o }}</span></td>
            <td v-if="anyDescription">{{ p.description }}</td>
          </tr>
          <tr v-for="source in leftOut" :key="`out:${source}`" class="is-excluded">
            <th scope="row"><span class="overview-same">left out</span></th>
            <td></td>
            <td><code>{{ source }}</code></td>
            <td :colspan="4 + Number(anyReadAs) + Number(anyDefault) + Number(anyOptions) + Number(anyDescription)"></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
