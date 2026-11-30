<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDialog, useToast } from 'buefy'
import { toFailure } from '../api/client'
import type { SchemaSummary } from '../api/types'
import { signInLinks } from '../lib/signIn'
import { usePreferencesStore } from '../stores/preferences'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * The signed-in account's schemas, the most recently changed first: each one's name and
 * description, its fields, and what was made with it. A schema can be named and described
 * here, used for another file with the same columns, and deleted once nothing uses it.
 */
const store = useWorkspaceStore()
const prefs = usePreferencesStore()
const route = useRoute()
const router = useRouter()
const dialog = useDialog()
const toast = useToast()

const PAGE = 25
const signedIn = computed(() => !!store.account && store.account.account !== 'guest')
const signIn = computed(() => (store.account?.account === 'guest' ? signInLinks(store.account.login, route.fullPath) : []))

const schemas = ref<SchemaSummary[]>([])
const total = ref(0)
const page = ref(1)
const loading = ref(false)
const problem = ref<string | null>(null)

let request = 0
async function load() {
  if (!signedIn.value) return
  const mine = ++request
  loading.value = true
  problem.value = null
  try {
    const list = await store.api.schemas({ page: page.value, limit: PAGE })
    if (mine !== request) return
    schemas.value = list.schemas
    total.value = list.total
  } catch (err) {
    if (mine === request) problem.value = toFailure(err, prefs.api).message
  } finally {
    if (mine === request) loading.value = false
  }
}
watch([signedIn, page, () => prefs.api], load, { immediate: true })

function when(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** How many fields are named in the row before the rest are counted. */
const SHOWN_FIELDS = 6

/** The schema whose name and description are being typed, and what has been typed. */
const editing = ref('')
const name = ref('')
const description = ref('')
const saving = ref(false)
const editProblem = ref<string | null>(null)

function edit(schema: SchemaSummary) {
  editing.value = schema.id
  name.value = schema.name
  description.value = schema.description ?? ''
  editProblem.value = null
}

async function save(schema: SchemaSummary) {
  if (!name.value.trim() || saving.value) return
  saving.value = true
  editProblem.value = await store.saveSchema(schema.id, name.value.trim(), description.value.trim())
  saving.value = false
  if (editProblem.value) return
  editing.value = ''
  void load()
}

/** Goes to the converter for a file that is read with the schema. */
function use(schema: SchemaSummary) {
  store.aimSchema(schema)
  void router.push('/')
}

function remove(schema: SchemaSummary) {
  dialog?.confirm({
    title: 'Delete schema',
    // the dialog shows its message as HTML
    message: `<p>Delete <strong>${schema.name.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}</strong> and its ${schema.versions === 1 ? 'version' : `${schema.versions} versions`}? No dataset uses it.</p><p>This cannot be undone.</p>`,
    type: 'is-danger',
    hasIcon: true,
    icon: 'delete-alert-outline',
    confirmText: 'Delete',
    cancelText: 'Keep it',
    onConfirm: async () => {
      try {
        await store.api.deleteSchema(schema.id)
        toast?.open({ message: `${schema.name} was deleted.`, type: 'is-success', duration: 4000, position: 'is-bottom' })
      } catch (err) {
        toast?.open({ message: `Not deleted: ${toFailure(err, prefs.api).message}`, type: 'is-danger', duration: 6000, position: 'is-bottom' })
      }
      if (schemas.value.length === 1 && page.value > 1) page.value -= 1
      else void load()
    },
  })
}

const summary = computed(() => {
  if (!total.value) return ''
  const from = (page.value - 1) * PAGE + 1
  const to = Math.min(page.value * PAGE, total.value)
  return total.value <= PAGE ? `${total.value} ${total.value === 1 ? 'schema' : 'schemas'}` : `${from} to ${to} of ${total.value} schemas`
})
</script>

<template>
  <section class="view-page view-schemas">
    <div v-if="!store.account" class="datasets-empty">Loading your account…</div>

    <div v-else-if="!signedIn" class="datasets-empty">
      <span class="icon"><i class="mdi mdi-file-tree-outline" /></span>
      Schemas are kept for signed-in accounts.
      <template v-if="signIn.length">
        <template v-for="(link, i) in signIn" :key="link.provider">{{ i ? ' or ' : ' ' }}<a :href="link.href">Sign in with {{ link.name }}</a></template>
        to see yours.
      </template>
    </div>

    <template v-else>
      <header class="datasets-toolbar">
        <span class="datasets-summary">{{ summary || (loading ? 'Loading…' : 'No schemas') }}</span>
        <span class="schemas-about">A schema is what a row looks like and how a worksheet is read into it. Name one to use it for other files with the same columns.</span>
        <b-button class="datasets-refresh" size="is-small" icon-left="refresh" :loading="loading" @click="load">Refresh</b-button>
      </header>

      <b-notification v-if="problem" class="datasets-problem" type="is-danger" :closable="false" role="alert">{{ problem }}</b-notification>

      <p v-if="!loading && !problem && !schemas.length" class="datasets-empty">
        <span class="icon"><i class="mdi mdi-file-tree-outline" /></span>
        No schemas yet. <RouterLink to="/">Convert a spreadsheet</RouterLink>, and the schema made for it is listed here.
      </p>

      <div v-if="schemas.length" class="datasets-scroll">
        <table class="datasets-table schemas-table table is-narrow is-hoverable is-fullwidth">
          <thead>
            <tr>
              <th scope="col">Schema</th>
              <th scope="col">Fields</th>
              <th scope="col">Version</th>
              <th scope="col">Used by</th>
              <th scope="col">Changed</th>
              <th scope="col"><span class="is-sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in schemas" :key="s.id" :class="{ 'is-muted': !s.custom && !s.datasets }">
              <th scope="row" class="datasets-name schemas-name">
                <form v-if="editing === s.id" class="schemas-edit" @submit.prevent="save(s)">
                  <b-input v-model="name" size="is-small" maxlength="120" :has-counter="false" required aria-label="Schema name" placeholder="Name" />
                  <b-input v-model="description" size="is-small" maxlength="2000" :has-counter="false" aria-label="Description" placeholder="What a row is, and what the schema is for" />
                  <span class="buttons are-small">
                    <b-button native-type="submit" type="is-primary" icon-left="content-save-outline" :loading="saving" :disabled="!name.trim()">Save</b-button>
                    <b-button :disabled="saving" @click="editing = ''">Cancel</b-button>
                  </span>
                  <span v-if="editProblem" class="schema-identity-problem" role="alert">{{ editProblem }}</span>
                </form>
                <template v-else>
                  <span class="datasets-title">{{ s.name }}</span>
                  <b-tag v-if="!s.custom" class="schemas-auto" size="is-small" type="is-dark" title="Still named after the collection it was made for">Not named</b-tag>
                  <span v-if="s.description" class="datasets-source schemas-description">{{ s.description }}</span>
                </template>
              </th>
              <td class="schemas-fields">
                <span class="schemas-count">{{ s.fields.length }}</span>
                <code v-for="f in s.fields.slice(0, SHOWN_FIELDS)" :key="f.path" :class="{ 'is-key': s.primary_key.includes(f.path) }" :title="`${f.type}${f.required ? ', required' : ''}${s.primary_key.includes(f.path) ? ', primary key' : ''}`">{{ f.path }}</code>
                <span v-if="s.fields.length > SHOWN_FIELDS" class="datasets-source" :title="s.fields.slice(SHOWN_FIELDS).map((f) => f.path).join(', ')">and {{ s.fields.length - SHOWN_FIELDS }} more</span>
              </td>
              <td class="datasets-date">
                <template v-if="s.version">v{{ s.version.version }} <span class="datasets-source">{{ s.version.status }}{{ s.versions > 1 ? ` · ${s.versions} versions` : '' }}</span></template>
              </td>
              <td>
                {{ s.datasets === 1 ? '1 dataset' : `${s.datasets} datasets` }}
                <span v-if="s.collections.length" class="datasets-source" :title="s.collections.map((c) => c.name).join(', ')">{{ s.collections.slice(0, 3).map((c) => c.name).join(', ') }}{{ s.collections.length > 3 ? ` and ${s.collections.length - 3} more` : '' }}</span>
              </td>
              <td class="datasets-date">{{ when(s.updated_at) }}</td>
              <td class="datasets-actions">
                <b-tooltip label="Upload a file as a new dataset read with this schema: previewed and checked against it first" position="is-left" multilined>
                  <b-button size="is-small" icon-left="file-upload-outline" :disabled="!s.version" @click="use(s)">Use for a file</b-button>
                </b-tooltip>
                <b-tooltip label="Give it a name and a description of its own" position="is-left" multilined>
                  <b-button size="is-small" icon-left="pencil-outline" :disabled="!store.canCustomise || editing === s.id" @click="edit(s)">{{ s.custom ? 'Rename' : 'Name it' }}</b-button>
                </b-tooltip>
                <b-tooltip :label="s.datasets ? 'In use: delete the datasets made with it first' : 'Delete this schema and its versions for good'" position="is-left" multilined>
                  <b-button size="is-small" type="is-danger" outlined icon-left="delete-outline" :disabled="s.datasets > 0" :aria-label="`Delete ${s.name}`" @click="remove(s)">Delete</b-button>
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
