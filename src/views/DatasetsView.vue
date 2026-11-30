<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toFailure } from '../api/client'
import type { DatasetSummary } from '../api/types'
import { useDeleteDataset } from '../lib/deleteDataset'
import { signInLinks } from '../lib/signIn'
import { usePreferencesStore } from '../stores/preferences'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * The signed-in account's datasets, newest first: what each holds, when it was imported
 * and when it goes, the file it came from, and the address its rows are served from. One
 * whose source file the API still has can be opened again to change its settings, and any of them can be
 * deleted. Without an account there
 * is no history to show, only the way to sign in.
 */
const store = useWorkspaceStore()
const prefs = usePreferencesStore()
const route = useRoute()
const router = useRouter()

const PAGE = 25
const signedIn = computed(() => !!store.account && store.account.account !== 'guest')
const signIn = computed(() => (store.account?.account === 'guest' ? signInLinks(store.account.login, route.fullPath) : []))

const datasets = ref<DatasetSummary[]>([])
const total = ref(0)
const page = ref(1)
/** Newest first unless turned round by a click on the date heading. */
const oldestFirst = ref(false)
/** Uploads that were never published, and imports since replaced or expired, are left out unless asked for. */
const everything = ref(false)
const loading = ref(false)
const problem = ref<string | null>(null)
/** How many datasets are left out of an empty list: unpublished, replaced or expired ones. */
const hidden = ref(0)

let request = 0
async function load() {
  if (!signedIn.value) return
  const mine = ++request
  loading.value = true
  problem.value = null
  try {
    const list = await store.api.datasets({
      page: page.value,
      limit: PAGE,
      sort: oldestFirst.value ? 'created_at' : '-created_at',
      status: everything.value ? undefined : 'imported,importing',
    })
    // a later request has gone out since: its answer is the one to show
    if (mine !== request) return
    datasets.value = list.datasets
    total.value = list.total
    hidden.value = 0
    // nothing imported: say how many others there are, since they are a switch away
    if (!everything.value && !list.total) {
      const all = await store.api.datasets({ limit: 1 })
      if (mine === request) hidden.value = all.total
    }
  } catch (err) {
    if (mine === request) problem.value = toFailure(err, prefs.api).message
  } finally {
    if (mine === request) loading.value = false
  }
}
watch([signedIn, page, () => prefs.api], load, { immediate: true })
// a different list altogether: back to its first page
watch([oldestFirst, everything], () => {
  if (page.value === 1) load()
  else page.value = 1
})

const STATUS: Record<string, { label: string; type: string } | undefined> = {
  imported: { label: 'Imported', type: 'is-success' },
  importing: { label: 'Importing', type: 'is-info' },
  mapping: { label: 'Not published', type: 'is-dark' },
  superseded: { label: 'Replaced', type: 'is-dark' },
  failed: { label: 'Failed', type: 'is-danger' },
  expired: { label: 'Expired', type: 'is-warning' },
}

function endpoint(dataset: DatasetSummary): string {
  // by its collection: the address that goes on serving its rows when more are added
  return `${prefs.api}/datasets/${dataset.collection.id}`
}

/** A date as the reader's own locale writes it, with the time to the minute. */
function when(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** The day alone, for when a dataset goes. */
function day(iso: string | null): string {
  if (!iso) return 'Kept'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString(undefined, { dateStyle: 'medium' })
}

/** The dataset being opened for editing, and what stopped it if anything did. */
const opening = ref('')
const openProblem = ref<string | null>(null)

/** Opens the dataset in the converter with its saved settings, to change and publish again. */
/** Goes to the converter for a file that adds to the dataset, or that starts from its settings. */
function aim(mode: 'into' | 'like', dataset: DatasetSummary) {
  store.aimUpload(mode, dataset)
  void router.push('/')
}

async function edit(dataset: DatasetSummary) {
  opening.value = dataset.id
  openProblem.value = null
  const failed = await store.openDataset(dataset.id)
  opening.value = ''
  if (failed) {
    openProblem.value = `${dataset.name || dataset.filename || 'This dataset'} could not be opened: ${failed}`
    // the file may have gone since the list was fetched
    void load()
    return
  }
  void router.push('/')
}

const { ask } = useDeleteDataset()
/** Asks, deletes, and fetches the list again: the page may now be one short, or an earlier import current. */
async function remove(dataset: DatasetSummary) {
  const published = dataset.status === 'imported' || dataset.status === 'superseded'
  const gone = await ask({ id: dataset.id, name: dataset.name || dataset.filename || dataset.id, published, rows: dataset.num_rows, series: dataset.collection.current === dataset.id ? dataset.series : 1 })
  if (!gone) return
  if (datasets.value.length === 1 && page.value > 1) page.value -= 1
  else void load()
}

const copied = ref('')
async function copy(dataset: DatasetSummary) {
  try {
    await navigator.clipboard.writeText(endpoint(dataset))
    copied.value = dataset.id
    setTimeout(() => copied.value === dataset.id && (copied.value = ''), 1500)
  } catch {
    // no clipboard here: the address is in the link beside the button
  }
}

const summary = computed(() => {
  if (!total.value) return ''
  const from = (page.value - 1) * PAGE + 1
  const to = Math.min(page.value * PAGE, total.value)
  return total.value <= PAGE ? `${total.value} ${total.value === 1 ? 'dataset' : 'datasets'}` : `${from} to ${to} of ${total.value} datasets`
})
</script>

<template>
  <section class="view-page view-datasets">
    <div v-if="!store.account" class="datasets-empty">Loading your account…</div>

    <div v-else-if="!signedIn" class="datasets-empty">
      <span class="icon"><i class="mdi mdi-database-outline" /></span>
      A list of what you have imported is kept for signed-in accounts.
      <template v-if="signIn.length">
        <template v-for="(link, i) in signIn" :key="link.provider">{{ i ? ' or ' : ' ' }}<a :href="link.href">Sign in with {{ link.name }}</a></template>
        to see yours.
      </template>
    </div>

    <template v-else>
      <header class="datasets-toolbar">
        <span class="datasets-summary">{{ summary || (loading ? 'Loading…' : hidden ? `No published datasets · ${hidden} not shown` : 'No datasets') }}</span>
        <b-switch v-model="everything" size="is-small">Show unpublished, replaced and expired ones too</b-switch>
        <b-button class="datasets-refresh" size="is-small" icon-left="refresh" :loading="loading" @click="load">Refresh</b-button>
      </header>

      <b-notification v-if="problem" class="datasets-problem" type="is-danger" :closable="false" role="alert">{{ problem }}</b-notification>
      <b-notification v-if="openProblem" class="datasets-problem" type="is-warning" role="alert" aria-close-label="Dismiss" @close="openProblem = null">{{ openProblem }}</b-notification>

      <p v-if="!loading && !problem && !datasets.length" class="datasets-empty">
        <span class="icon"><i class="mdi mdi-database-off-outline" /></span>
        <template v-if="hidden">
          No published datasets, but <strong>{{ hidden === 1 ? '1 other' : `${hidden} others` }}</strong> not shown: uploads that were never published, and imports since replaced or expired.
          <b-button class="datasets-show-hidden" size="is-small" icon-left="eye-outline" @click="everything = true">Show {{ hidden === 1 ? 'it' : 'them' }}</b-button>
        </template>
        <template v-else>
          {{ everything ? 'Nothing has been uploaded from this account yet.' : 'Nothing has been imported from this account yet.' }}
          <RouterLink to="/">Convert a spreadsheet</RouterLink> and publish it, and it is listed here.
        </template>
      </p>

      <div v-if="datasets.length" class="datasets-scroll">
        <table class="datasets-table table is-narrow is-hoverable is-fullwidth">
          <thead>
            <tr>
              <th scope="col">Dataset</th>
              <th scope="col">Source file</th>
              <th scope="col">Status</th>
              <th scope="col" class="datasets-number">Rows</th>
              <th scope="col" :aria-sort="oldestFirst ? 'ascending' : 'descending'">
                <button type="button" class="datasets-sort" :title="oldestFirst ? 'Oldest first: click for newest first' : 'Newest first: click for oldest first'" @click="oldestFirst = !oldestFirst">
                  Uploaded <i class="mdi" :class="oldestFirst ? 'mdi-arrow-up' : 'mdi-arrow-down'" aria-hidden="true" />
                </button>
              </th>
              <th scope="col">Kept until</th>
              <th scope="col">Endpoint</th>
              <th scope="col"><span class="is-sr-only">Settings</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="d in datasets" :key="d.id" :class="{ 'is-muted': d.status !== 'imported' && d.status !== 'importing' }">
              <th scope="row" class="datasets-name">
                <span class="datasets-title">{{ d.name || d.filename || d.id }}</span>
                <span v-if="(d.series ?? 1) > 1" class="datasets-source">Import {{ d.series }}</span>
                <span v-if="d.schema?.custom" class="datasets-source" :title="d.schema.description ?? undefined"><i class="mdi mdi-file-tree-outline" aria-hidden="true" /> {{ d.schema.name }}</span>
              </th>
              <td class="datasets-file">
                <span class="datasets-filename" :class="{ 'is-gone': !d.source_available }">
                  <i class="mdi" :class="d.source_available ? 'mdi-file-table-outline' : 'mdi-file-remove-outline'" aria-hidden="true" /> {{ d.filename ?? 'Unknown' }}
                </span>
                <span class="datasets-source"><template v-if="d.sheet">Sheet {{ d.sheet }}</template><template v-if="!d.source_available">{{ d.sheet ? ' · ' : '' }}file deleted</template></span>
              </td>
              <td>
                <b-tag :type="STATUS[d.status]?.type" size="is-small">{{ STATUS[d.status]?.label ?? d.status }}</b-tag>
                <span v-if="d.error" class="datasets-error" :title="d.error"><i class="mdi mdi-alert-circle-outline" /></span>
              </td>
              <td class="datasets-number">
                {{ d.num_rows.toLocaleString() }}<span v-if="d.num_invalid" class="datasets-invalid" :title="`${d.num_invalid} rows were flagged invalid and are hidden from queries`"> ({{ d.num_invalid }} invalid)</span>
              </td>
              <td class="datasets-date" :title="d.imported_at ? `Imported ${when(d.imported_at)}` : undefined">{{ when(d.created_at) }}</td>
              <td class="datasets-date">{{ day(d.expires_at) }}</td>
              <td class="datasets-endpoint">
                <template v-if="d.status === 'imported'">
                  <a :href="`${endpoint(d)}?limit=10`" target="_blank" rel="noopener" title="Open the first 10 rows"><i class="mdi mdi-open-in-new" /> Rows</a>
                  <a :href="`${endpoint(d)}/export`" title="Download every row as JSON"><i class="mdi mdi-download" /> JSON</a>
                  <b-button size="is-small" :icon-left="copied === d.id ? 'check' : 'content-copy'" @click="copy(d)">{{ copied === d.id ? 'Copied' : 'Copy address' }}</b-button>
                </template>
              </td>
              <td class="datasets-actions">
                <template v-if="d.status === 'imported'">
                  <b-tooltip label="Upload a file whose rows are added to this dataset: previewed and checked against it first" position="is-left" multilined>
                    <b-button size="is-small" icon-left="database-plus-outline" @click="aim('into', d)">Add rows</b-button>
                  </b-tooltip>
                  <b-tooltip label="Upload a file as a new dataset that starts from this one's settings" position="is-left" multilined>
                    <b-button size="is-small" icon-left="content-copy" @click="aim('like', d)">Reuse settings</b-button>
                  </b-tooltip>
                </template>
                <b-tooltip :label="d.source_available ? 'Open in the converter with its saved settings' : 'The source file has been deleted, so its settings can no longer be changed. Upload it again to make a new version.'" position="is-left" multilined>
                  <b-button size="is-small" icon-left="pencil-outline" :disabled="!d.source_available || d.status === 'importing' || (!!opening && opening !== d.id)" :loading="opening === d.id" @click="edit(d)">Edit settings</b-button>
                </b-tooltip>
                <b-tooltip :label="d.status === 'importing' ? 'It can be deleted once the import has finished' : 'Delete this dataset and its rows for good'" position="is-left" multilined>
                  <b-button class="datasets-delete" size="is-small" type="is-danger" outlined icon-left="delete-outline" :disabled="d.status === 'importing'" :aria-label="`Delete ${d.name || d.filename || d.id}`" @click="remove(d)">Delete</b-button>
                </b-tooltip>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <b-pagination v-if="total > PAGE" v-model="page" class="datasets-pages" :total="total" :per-page="PAGE" size="is-small" order="is-centered" aria-next-label="Next page" aria-previous-label="Previous page" aria-page-label="Page" aria-current-label="Current page" />
    </template>
  </section>
</template>
