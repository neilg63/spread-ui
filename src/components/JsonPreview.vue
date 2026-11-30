<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { JsonViewer } from 'vue3-json-viewer'
import { useTheme } from '../lib/theme'
import { usePreferencesStore } from '../stores/preferences'
import { useWorkspaceStore } from '../stores/workspace'
import MappingOverview from './MappingOverview.vue'
import SchemaIdentity from './SchemaIdentity.vue'
import SchemaOverview from './SchemaOverview.vue'

/**
 * The output, in place of the worksheet: the first rows as they will be served, or the
 * schema of a row together with the mapping that produces it. Rows are JSON; the schema
 * and the mapping are laid out to be read as one, with the JSON of each a switch away.
 */
const props = defineProps<{ tab: 'rows' | 'schema' }>()
const store = useWorkspaceStore()
const prefs = usePreferencesStore()
const { theme } = useTheme()
const sheet = computed(() => store.sheet!)

/** How the schema is shown: laid out with the mapping behind it, or either of the two documents as JSON. */
type Form = 'overview' | 'schema' | 'mapping'
const form = ref<Form>('overview')
const FORMS: { id: Form; label: string; icon: string }[] = [
  { id: 'overview', label: 'Overview', icon: 'table' },
  { id: 'schema', label: 'JSON Schema', icon: 'code-json' },
  { id: 'mapping', label: 'Mapping JSON', icon: 'tune-variant' },
]
const raw = computed(() => props.tab === 'rows' || form.value !== 'overview')

const doc = computed(() => store.compiled?.doc ?? {})
const shown = computed<unknown>(() => {
  if (props.tab === 'rows') return sheet.value.rows
  return form.value === 'mapping' ? doc.value : (sheet.value.definition ?? {})
})
/**
 * The viewer is drawn afresh for each new value: patched in place, it can show an
 * array's items in the wrong order.
 */
const version = ref(0)
watch(shown, () => (version.value += 1))

/** Whether the rows on show were made from other settings than the current ones. */
const behind = computed(() => store.stale || sheet.value.problems.length > 0 || !!sheet.value.previewError)

const CAPTIONS: Record<Form, string> = {
  overview: 'One row of the output and how it is made: its properties, the columns they come from, and how the endpoint can query each.',
  schema: 'One row of the output, as the JSON Schema stored with the published version.',
  mapping: 'The mapping sent to the API: only what differs from the defaults.',
}
</script>

<template>
  <section class="json-preview" :aria-label="tab === 'rows' ? 'Rows as JSON' : 'Schema'">
    <header class="json-preview-header">
      <p v-if="tab === 'rows'" class="json-preview-caption">
        <template v-if="behind && sheet.rows.length">The rows below are from the last settings that worked.</template>
        <template v-else>The first {{ sheet.rows.length }} {{ sheet.rows.length === 1 ? 'row' : 'rows' }} as the endpoint will serve them.</template>
      </p>
      <p v-else class="json-preview-caption">{{ CAPTIONS[form] }}</p>

      <div v-if="tab === 'schema'" class="json-preview-forms tabs is-small is-toggle" role="tablist" aria-label="Shown as">
        <ul>
          <li v-for="f in FORMS" :key="f.id" :class="{ 'is-active': form === f.id }">
            <a role="tab" :aria-selected="form === f.id" tabindex="0" @click="form = f.id" @keydown.enter.prevent="form = f.id">
              <span class="icon is-small"><i class="mdi" :class="`mdi-${f.icon}`" /></span><span>{{ f.label }}</span>
            </a>
          </li>
        </ul>
      </div>
    </header>

    <div class="json-preview-body" :class="{ 'is-behind': behind && (tab === 'rows' || form !== 'mapping'), 'is-laid-out': !raw }">
      <JsonViewer v-if="raw" :key="version" :value="shown" :expand-depth="tab === 'rows' ? prefs.jsonDepth : 6" :theme="theme" copyable expanded />
      <template v-else>
        <SchemaIdentity v-if="sheet.schema" :schema="sheet.schema" />
        <MappingOverview :doc="doc" part="terms" />
        <SchemaOverview :definition="sheet.definition" :field-spec="sheet.fieldSpec" :doc="doc" />
        <MappingOverview :doc="doc" part="patterns" />
      </template>
    </div>
  </section>
</template>
