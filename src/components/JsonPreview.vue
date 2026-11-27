<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { JsonViewer } from 'vue3-json-viewer'
import { useTheme } from '../lib/theme'
import { usePreferencesStore } from '../stores/preferences'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * The output as JSON, fetched again a moment after any setting changes: the first rows as
 * they will be served, the mapping document that produces them, and the schema of a row.
 */
const store = useWorkspaceStore()
const prefs = usePreferencesStore()
const { theme } = useTheme()
const sheet = computed(() => store.sheet!)

const tab = ref<'rows' | 'mapping' | 'schema'>('rows')
const TABS = [
  { value: 'rows', label: 'Rows', icon: 'code-json' },
  { value: 'mapping', label: 'Mapping', icon: 'tune-variant' },
  { value: 'schema', label: 'Schema', icon: 'file-tree-outline' },
] as const

const shown = computed<unknown>(() => {
  if (tab.value === 'mapping') return store.compiled?.doc ?? {}
  if (tab.value === 'schema') return sheet.value.definition ?? {}
  return sheet.value.rows
})
/**
 * The viewer is drawn afresh for each new value: patched in place, it can show an
 * array's items in the wrong order.
 */
const version = ref(0)
watch(shown, () => (version.value += 1))

/** Problems that belong to no one column: those are listed here, the rest in the column's editor too. */
const problems = computed(() => sheet.value.problems)
/** Whether the rows on show were made from other settings than the current ones. */
const behind = computed(() => store.stale || problems.value.length > 0 || !!sheet.value.previewError)

const status = computed(() => {
  if (sheet.value.loading) return { text: 'Updating…', icon: 'loading mdi-spin', kind: 'is-loading' }
  if (sheet.value.previewError) return { text: 'Could not update', icon: 'alert-circle-outline', kind: 'is-error' }
  if (problems.value.length) return { text: `${problems.value.length === 1 ? 'A setting needs' : `${problems.value.length} settings need`} attention`, icon: 'alert-circle-outline', kind: 'is-error' }
  if (store.stale) return { text: prefs.autoPreview ? 'Settings changed…' : 'Settings changed', icon: 'pencil-outline', kind: 'is-stale' }
  return { text: 'Up to date', icon: 'check', kind: 'is-fresh' }
})

function where(problem: { path: string; column?: string }): string {
  if (problem.column) return problem.column
  return problem.path.replace(/^column:/, '') || 'mapping'
}
</script>

<template>
  <section class="json-preview" aria-label="JSON preview">
    <header class="json-preview-header">
      <div class="json-preview-tabs tabs is-small is-toggle" role="tablist">
        <ul>
          <li v-for="t in TABS" :key="t.value" :class="{ 'is-active': tab === t.value }">
            <a role="tab" :aria-selected="tab === t.value" @click="tab = t.value">
              <span class="icon is-small"><i class="mdi" :class="`mdi-${t.icon}`" /></span><span>{{ t.label }}</span>
            </a>
          </li>
        </ul>
      </div>
      <span class="json-preview-status" :class="status.kind" role="status">
        <span class="icon is-small"><i class="mdi" :class="`mdi-${status.icon}`" /></span>{{ status.text }}
      </span>
      <b-button v-if="store.stale && !prefs.autoPreview" class="json-preview-refresh" size="is-small" type="is-primary" icon-left="refresh" :loading="sheet.loading" @click="store.refreshPreview(sheet)">
        Update
      </b-button>
    </header>

    <b-notification v-if="sheet.previewError" class="json-preview-error" type="is-danger" :closable="false" role="alert">{{ sheet.previewError }}</b-notification>
    <ul v-if="problems.length" class="json-preview-problems" role="alert">
      <li v-for="(p, i) in problems" :key="i">
        <a v-if="p.column" role="button" @click="store.selectedColumn = p.column">{{ where(p) }}</a><strong v-else>{{ where(p) }}</strong>: {{ p.message }}
      </li>
    </ul>

    <p v-if="tab === 'rows'" class="json-preview-caption">
      <template v-if="behind && sheet.rows.length">The rows below are from the last settings that worked.</template>
      <template v-else>The first {{ sheet.rows.length }} {{ sheet.rows.length === 1 ? 'row' : 'rows' }} as the endpoint will serve them.</template>
    </p>
    <p v-else-if="tab === 'mapping'" class="json-preview-caption">The mapping document sent to the API: only what differs from the defaults.</p>
    <p v-else class="json-preview-caption">JSON Schema of one row, as stored with the published version.</p>

    <div class="json-preview-body" :class="{ 'is-behind': behind && tab === 'rows' }">
      <JsonViewer :key="version" :value="shown" :expand-depth="tab === 'rows' ? prefs.jsonDepth : 6" :theme="theme" copyable expanded />
    </div>
  </section>
</template>
