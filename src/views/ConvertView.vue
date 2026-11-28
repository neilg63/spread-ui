<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { signInLinks } from '../lib/signIn'
import EndpointPanel from '../components/EndpointPanel.vue'
import FilterBuilder from '../components/FilterBuilder.vue'
import GroupsPanel from '../components/GroupsPanel.vue'
import JsonPreview from '../components/JsonPreview.vue'
import SheetOptions from '../components/SheetOptions.vue'
import SheetTable from '../components/SheetTable.vue'
import UploadDropzone from '../components/UploadDropzone.vue'
import { useWorkspaceStore } from '../stores/workspace'

const store = useWorkspaceStore()
const route = useRoute()
/** Ways for a guest to sign in, where the API offers any. */
const signIn = computed(() => (store.account?.account === 'guest' ? signInLinks(store.account.login, route.fullPath) : []))

/** How the sheet on show compares with the dataset it adds to or took its settings from. */
const fit = computed(() => store.sheet?.compatibility ?? null)
const fitNotes = computed(() => {
  const c = fit.value
  if (!c) return []
  const notes: string[] = []
  const list = (paths: string[]) => paths.join(', ')
  if (c.key_missing.length) notes.push(`The primary key needs ${list(c.key_missing)}, which this sheet does not have: its rows could not be matched to those already there.`)
  if (c.missing.length) notes.push(`Not in this sheet: ${list(c.missing)}. ${c.joins ? 'Rows added from it would be without them.' : 'Settings for them are ignored.'}`)
  if (c.changed.length) notes.push(`A different type here: ${c.changed.map((f) => `${f.path} (${f.was} before, ${f.now} now)`).join(', ')}.`)
  if (c.added.length) notes.push(`New in this sheet: ${list(c.added)}.${c.joins ? ' Rows already there would be without them.' : ''}`)
  if (c.joins && c.compatible) notes.push(c.primary_key.length ? `Rows are matched on ${list(c.primary_key)}: those already there are updated, the rest are added.` : 'No primary key is set, so every row is added after those already there. Set one under Sheet settings to update matching rows instead.')
  return notes
})

/** The settings open over the worksheet, if any. The worksheet itself is always on show. */
type Pane = 'groups' | 'filter' | 'sheet'
const pane = ref<Pane | ''>('')
const panes = computed<{ id: Pane; label: string; icon: string; disabled: boolean }[]>(() => {
  const groups = store.sheet?.draft.groups.length ?? 0
  return [
    { id: 'groups', label: groups ? `Groups (${groups})` : 'Groups', icon: 'code-braces', disabled: !store.canCustomise },
    { id: 'filter', label: 'Filter', icon: 'filter-outline', disabled: !store.canCustomise },
    { id: 'sheet', label: 'Sheet settings', icon: 'table-cog', disabled: false },
  ]
})

/** Opens a pane, or closes the one already open. */
function togglePane(id: Pane) {
  pane.value = pane.value === id ? '' : id
}

// One overlay at a time: a column's settings and these take the same place over the table.
watch(pane, (now) => {
  if (now) store.editorOpen = false
})
watch(
  () => store.editorOpen,
  (open) => {
    if (open) pane.value = ''
  },
)
watch(
  () => store.sheet?.datasetId,
  () => (pane.value = ''),
)

const bar = ref<HTMLElement | null>(null)
const overlay = ref<HTMLElement | null>(null)

/** A click away from the overlay and its tabs closes it. */
function clickedAway(event: MouseEvent) {
  if (!pane.value) return
  const target = event.target as HTMLElement | null
  // gone from the page by now: something in the overlay that its own click removed
  if (!target?.isConnected) return
  // a menu of the overlay's own, which Buefy may draw outside it
  if (overlay.value?.contains(target) || bar.value?.contains(target) || target.closest('.dropdown-menu, .autocomplete')) return
  pane.value = ''
}
function pressedEscape(event: KeyboardEvent) {
  if (event.key === 'Escape' && pane.value) pane.value = ''
}
onMounted(() => {
  document.addEventListener('mousedown', clickedAway)
  document.addEventListener('keydown', pressedEscape)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', clickedAway)
  document.removeEventListener('keydown', pressedEscape)
})
</script>

<template>
  <section class="view-page view-convert">
    <p v-if="!store.upload" class="view-subtitle subtitle">Turn a spreadsheet into a JSON API: upload it, shape the output, publish.</p>

    <b-notification v-if="store.accountError" class="convert-account-error" type="is-warning" :closable="false" role="alert">
      {{ store.accountError }} <RouterLink to="/settings">Settings</RouterLink>
    </b-notification>

    <UploadDropzone />

    <ol v-if="!store.upload" class="convert-steps">
      <li><span class="icon"><i class="mdi mdi-table-eye" /></span><strong>Preview</strong> the first rows of each worksheet as a table.</li>
      <li><span class="icon"><i class="mdi mdi-rename-box-outline" /></span><strong>Rename and cast</strong> columns: numbers, yes/no values, dates and times, lists.</li>
      <li><span class="icon"><i class="mdi mdi-code-braces" /></span><strong>Group</strong> related columns into nested objects and lists.</li>
      <li><span class="icon"><i class="mdi mdi-api" /></span><strong>Publish</strong> the rows as an endpoint with filtering, sorting and paging.</li>
    </ol>

    <template v-if="store.sheet">
      <b-notification v-if="!store.canCustomise && signIn.length" class="convert-locked" type="is-info" :closable="false">
        Without an account you can change how the sheet is read, preview it and publish it. To rename, cast and group columns,
        <template v-for="(link, i) in signIn" :key="link.provider">{{ i ? ' or ' : '' }}<a :href="link.href">sign in with {{ link.name }}</a></template>.
        What you have uploaded comes with you.
      </b-notification>
      <b-notification v-else-if="!store.canCustomise" class="convert-locked" type="is-info" :closable="false">
        This API only lets your account ({{ store.account?.allowance.plan }}) change how the sheet is read. Renaming, casting and grouping columns need the
        <code>custom_schema</code> feature on the plan.
      </b-notification>
      <p v-if="store.skipped.length" class="convert-skipped">
        <span class="icon is-small"><i class="mdi mdi-table-off" /></span>
        Left out: <span v-for="(s, i) in store.skipped" :key="i">{{ i ? '; ' : '' }}<strong>{{ s.sheet ?? `sheet ${s.sheet_index + 1}` }}</strong> ({{ s.reason }})</span>.
      </p>

      <div v-if="store.sheets.length > 1" class="convert-sheets tabs is-boxed" role="tablist" aria-label="Worksheets">
        <ul>
          <li v-for="(s, i) in store.sheets" :key="s.datasetId" :class="{ 'is-active': i === store.active }">
            <a role="tab" :aria-selected="i === store.active" @click="store.selectSheet(i)">
              <span class="icon is-small"><i class="mdi" :class="s.published ? 'mdi-api' : 'mdi-table'" /></span>
              <span>{{ s.sheet ?? `Sheet ${s.sheetIndex + 1}` }}</span>
            </a>
          </li>
        </ul>
      </div>

      <p v-if="store.sheet.reusedMapping" class="convert-reused">
        <span class="icon is-small"><i class="mdi mdi-history" /></span>
        This sheet was uploaded before: the mapping saved then has been applied.
      </p>

      <div v-if="fit" class="convert-fit" :class="fit.compatible ? 'is-ok' : 'is-warning'" role="status">
        <span class="icon"><i class="mdi" :class="fit.compatible ? 'mdi-check-circle-outline' : 'mdi-alert-outline'" /></span>
        <div>
          <p class="convert-fit-title">
            <template v-if="fit.joins">{{ fit.compatible ? 'This sheet matches' : 'This sheet does not match' }} <strong>{{ fit.with.name }}</strong>, which its rows would be added to.</template>
            <template v-else>Read with the settings of <strong>{{ fit.with.name }}</strong>{{ fit.compatible ? ', which fit it.' : ', which do not all fit it.' }}</template>
            <template v-if="!fit.compatible && store.sheets.length > 1"> Another worksheet may fit better: see the tabs below.</template>
          </p>
          <ul v-if="fitNotes.length" class="convert-fit-notes">
            <li v-for="(note, i) in fitNotes" :key="i">{{ note }}</li>
          </ul>
        </div>
      </div>

      <div class="convert-panes">
        <div class="convert-pane-bar">
        <div ref="bar" class="convert-pane-tabs tabs is-small is-boxed">
          <ul>
            <li v-for="p in panes" :key="p.id" :class="{ 'is-active': pane === p.id, 'is-disabled': p.disabled }">
              <a role="button" :aria-expanded="pane === p.id" :aria-disabled="p.disabled" :tabindex="p.disabled ? -1 : 0" @click="!p.disabled && togglePane(p.id)" @keydown.enter.prevent="!p.disabled && togglePane(p.id)" @keydown.space.prevent="!p.disabled && togglePane(p.id)">
                <span class="icon is-small"><i class="mdi" :class="`mdi-${p.icon}`" /></span>
                <span>{{ p.label }}</span>
              </a>
            </li>
          </ul>
        </div>

        <div v-if="pane" ref="overlay" class="convert-pane-overlay" :class="`is-${pane}`" role="dialog" :aria-label="panes.find((p) => p.id === pane)?.label">
          <header class="convert-pane-header">
            <h3 class="convert-pane-title">{{ panes.find((p) => p.id === pane)?.label }}</h3>
            <b-button size="is-small" icon-left="close" aria-label="Close" @click="pane = ''" />
          </header>
          <GroupsPanel v-if="pane === 'groups'" />
          <FilterBuilder v-else-if="pane === 'filter'" />
          <SheetOptions v-else />
        </div>
        </div>

        <SheetTable :key="store.sheet.datasetId" @groups="pane = 'groups'" />
      </div>

      <div class="convert-output columns is-variable is-4">
        <div class="column is-7-desktop"><JsonPreview /></div>
        <div class="column is-5-desktop"><EndpointPanel /></div>
      </div>
    </template>
  </section>
</template>
