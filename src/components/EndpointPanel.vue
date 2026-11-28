<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ImportMode } from '../api/types'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * Publishing: saves the mapping, imports every row, and gives the address the rows are
 * then served from, with a few ready-made queries.
 */
const store = useWorkspaceStore()
const sheet = computed(() => store.sheet!)

const url = computed(() => store.endpointUrl(sheet.value))
const published = computed(() => sheet.value.published)
/** Whether the mapping has changed since it was published. */
const changed = computed(() => !!published.value && JSON.stringify(store.compiled?.doc) !== sheet.value.publishedJson)
/** False once the API has deleted the source file: nothing more can be read from it. */
const sourceGone = computed(() => sheet.value.dataset?.source_available === false)
/** Added to a dataset whose key this sheet cannot supply: its rows could not be told apart from those there. */
const keyless = computed(() => !!sheet.value.compatibility?.joins && sheet.value.compatibility.key_missing.length > 0)
const blocked = computed(() => sheet.value.problems.length > 0 || !!store.compiled?.problems.length || sourceGone.value || (keyless.value && mode.value !== 'replace'))

const hasKey = computed(() => store.canLink && sheet.value.draft.primaryKey.length > 0)
/** The dataset this sheet's rows are added to, when it was uploaded into one. */
const joins = computed(() => (sheet.value.compatibility?.joins ? sheet.value.compatibility.with : null))
/** What the user chose; empty for the usual way, which `importMode` works out. */
const mode = ref<ImportMode | ''>('')
/** How the rows go in: as chosen, else added to the dataset they were uploaded into, by key where there is one. */
const importMode = computed<ImportMode | undefined>(() => {
  if (mode.value === 'append' && hasKey.value) return 'upsert'
  if (mode.value === 'upsert' && !hasKey.value) return joins.value ? 'append' : undefined
  if (mode.value) return mode.value
  if (joins.value) return hasKey.value ? 'upsert' : 'append'
  return undefined
})

const maxRows = computed(() => store.account?.allowance.max_rows ?? null)
const overLimit = computed(() => maxRows.value !== null && sheet.value.rowCount > maxRows.value)

const examples = computed(() => {
  const spec = sheet.value.fieldSpec
  const sortable = spec.find((f) => f.sortable && f.type !== 'array' && f.type !== 'object')
  const numeric = spec.find((f) => f.filterable && (f.type === 'number' || f.type === 'integer'))
  const list: { label: string; href: string }[] = [{ label: 'First 10 rows', href: `${url.value}?limit=10` }]
  if (sortable) list.push({ label: `Sorted by ${sortable.path}, descending`, href: `${url.value}?sort=-${encodeURIComponent(sortable.path)}&limit=10` })
  if (numeric) list.push({ label: `Where ${numeric.path} is above 0`, href: `${url.value}?filter=${encodeURIComponent(JSON.stringify({ [numeric.path]: { $gt: 0 } }))}` })
  list.push({ label: 'Download everything as JSON', href: `${url.value}/export` })
  list.push({ label: 'Download as JSON Lines', href: `${url.value}/export?format=jsonl` })
  return list
})

const copied = ref(false)
async function copy() {
  try {
    await navigator.clipboard.writeText(url.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {
    // Clipboard unavailable (an insecure origin, a denied permission): the link itself can still be copied.
  }
}
</script>

<template>
  <section class="endpoint-panel" :class="{ 'is-live': !!published }" aria-label="API endpoint">
    <header class="endpoint-header">
      <h3 class="endpoint-title">
        <span class="icon"><i class="mdi" :class="published ? 'mdi-api' : 'mdi-api-off'" /></span>
        {{ published ? 'Endpoint is live' : 'Publish as an API endpoint' }}
      </h3>
      <b-field v-if="joins" class="endpoint-mode">
        <b-select v-model="mode" size="is-small" aria-label="How rows are imported">
          <option value="">{{ hasKey ? 'Update rows that match the key, add the rest' : 'Add these rows after those already there' }}</option>
          <option value="replace">Replace all the rows already there</option>
        </b-select>
      </b-field>
      <b-field v-else-if="hasKey" class="endpoint-mode">
        <b-select v-model="mode" size="is-small" aria-label="How rows are imported">
          <option value="">Update by primary key when there is earlier data</option>
          <option value="upsert">Update rows by primary key, keep the rest</option>
          <option value="replace">Replace all rows</option>
        </b-select>
      </b-field>
      <b-button class="endpoint-publish" type="is-primary" :icon-left="published ? 'refresh' : 'rocket-launch-outline'" :loading="sheet.publishing" :disabled="blocked || (!!published && !changed)" @click="store.publish(sheet, importMode)">
        {{ published ? (changed ? 'Publish changes' : 'Published') : 'Publish' }}
      </b-button>
    </header>

    <b-notification v-if="sheet.publishError" class="endpoint-error" type="is-danger" role="alert" aria-close-label="Dismiss" @close="sheet.publishError = null">{{ sheet.publishError }}</b-notification>

    <p v-if="!published" class="endpoint-blurb">
      Publishing saves this mapping and imports {{ overLimit ? `the first ${maxRows!.toLocaleString()} of ${sheet.rowCount.toLocaleString()}` : `all ${sheet.rowCount.toLocaleString()}` }}
      {{ sheet.rowCount === 1 ? 'row' : 'rows' }}<template v-if="joins">{{ importMode === 'replace' ? ', in place of the rows of' : ', added to' }} <strong>{{ joins.name }}</strong></template>. They will be served from:
    </p>
    <p v-else class="endpoint-blurb">
      <strong>{{ published.num_rows.toLocaleString() }}</strong> {{ published.num_rows === 1 ? 'row' : 'rows' }} imported<template v-if="published.duration_ms"> in {{ published.duration_ms }} ms</template><template v-if="published.truncated"> (the first {{ published.row_limit?.toLocaleString() }} of {{ sheet.rowCount.toLocaleString() }}: the most {{ maxRows !== null && published.row_limit === maxRows ? 'your plan allows' : 'this import was set to take' }})</template><template v-if="published.rows_retained">, {{ published.rows_retained.toLocaleString() }} kept from before</template><template v-if="published.num_invalid">,
        <strong class="endpoint-invalid">{{ published.num_invalid.toLocaleString() }} flagged invalid</strong> (add <code>?include_invalid=true</code> to see them)</template>.
      <template v-if="changed"> The mapping has changed since: publish again to update the endpoint.</template>
    </p>

    <div class="endpoint-url">
      <a v-if="published" class="endpoint-link" :href="url" target="_blank" rel="noopener">{{ url }}</a>
      <span v-else class="endpoint-link is-pending">{{ url }}</span>
      <b-button class="endpoint-copy" size="is-small" :icon-left="copied ? 'check' : 'content-copy'" @click="copy">{{ copied ? 'Copied' : 'Copy' }}</b-button>
    </div>

    <ul v-if="published" class="endpoint-examples">
      <li v-for="example in examples" :key="example.href">
        <a :href="example.href" target="_blank" rel="noopener">{{ example.label }}</a>
      </li>
    </ul>
    <p v-if="published" class="endpoint-note">Also: <code>?q=</code> searches fields marked searchable, <code>?page=</code> and <code>?start=</code> page through the rows.</p>
    <p v-if="keyless && mode !== 'replace'" class="endpoint-note is-warning">This sheet lacks part of the dataset's primary key ({{ sheet.compatibility?.key_missing.join(', ') }}), so its rows cannot be added. Choose another worksheet or file, or replace the rows already there.</p>
    <p v-if="sourceGone" class="endpoint-note is-warning">The API has deleted the source file, so this mapping can no longer be changed. Upload the file again to publish a new version.</p>
  </section>
</template>
