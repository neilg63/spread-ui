<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { schemaFits } from '../lib/schemaFit'
import { signInLinks } from '../lib/signIn'
import EndpointPanel from '../components/EndpointPanel.vue'
import FilterBuilder from '../components/FilterBuilder.vue'
import GroupsPanel from '../components/GroupsPanel.vue'
import JsonPreview from '../components/JsonPreview.vue'
import PreviewStatus from '../components/PreviewStatus.vue'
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
  if (c.joins && c.compatible) notes.push(c.primary_key.length ? `Rows are matched on ${list(c.primary_key)}: those already there are updated, the rest are added.` : 'No primary key is set, so every row is added after those already there. Set one under Schema settings to update matching rows instead.')
  return notes
})

/**
 * A schema of the account's, named by its owner, that this worksheet has the columns
 * for and is not already under: offered so that a mapping made once is not made again.
 */
const declined = ref<string[]>([])
const offered = computed(() => {
  const sheet = store.sheet
  if (!sheet || !store.canCustomise || sheet.compatibility || sheet.published || declined.value.includes(sheet.datasetId)) return null
  return store.schemas.find((s) => s.custom && s.id !== sheet.schema?.id && schemaFits(s, sheet.columns)) ?? null
})
const applying = ref(false)
const applyProblem = ref<string | null>(null)
async function useOffered() {
  const sheet = store.sheet
  const schema = offered.value
  if (!sheet || !schema || applying.value) return
  applying.value = true
  applyProblem.value = await store.applySchema(sheet, schema.id)
  applying.value = false
}

/** The settings open over the worksheet, if any. The worksheet itself is always on show. */
type Pane = 'groups' | 'filter' | 'sheet'
const pane = ref<Pane | ''>('')
const panes = computed<{ id: Pane; label: string; icon: string; disabled: boolean }[]>(() => {
  const groups = store.sheet?.draft.groups.length ?? 0
  return [
    { id: 'groups', label: groups ? `Groups (${groups})` : 'Groups', icon: 'code-braces', disabled: !store.canCustomise },
    { id: 'filter', label: 'Filter', icon: 'filter-outline', disabled: !store.canCustomise },
    { id: 'sheet', label: 'Schema settings', icon: 'table-cog', disabled: false },
  ]
})

/** What fills the space under the bar: the worksheet, or the output it gives as rows or as a schema. */
type View = 'sheet' | 'rows' | 'schema'
const view = ref<View>('sheet')
const VIEWS: { id: View; label: string; icon: string }[] = [
  { id: 'sheet', label: 'Worksheet', icon: 'table' },
  { id: 'rows', label: 'JSON Rows', icon: 'code-json' },
  { id: 'schema', label: 'Schema', icon: 'file-tree-outline' },
]

/** A problem's place, for the list above the worksheet. */
function where(problem: { path: string; column?: string }): string {
  if (problem.column) return problem.column
  return problem.path.replace(/^column:/, '') || 'mapping'
}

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
    if (!open) return
    pane.value = ''
    // a column's settings hang from its heading, which only the worksheet has
    view.value = 'sheet'
  },
)
watch(
  () => store.sheet?.datasetId,
  () => (pane.value = ''),
)

const bar = ref<HTMLElement | null>(null)
const overlay = ref<HTMLElement | null>(null)

/** Where the overlay starts: under its tabs, or as far left of them as it needs to fit in the bar. */
const overlayLeft = ref(0)
function placeOverlay() {
  const tabs = bar.value
  const box = overlay.value
  if (!tabs || !box) return
  const room = (tabs.parentElement?.clientWidth ?? 0) - box.offsetWidth
  overlayLeft.value = Math.max(0, Math.min(tabs.offsetLeft, room))
}
watch(pane, () => void nextTick(placeOverlay), { flush: 'post' })

/**
 * The worksheet or its output takes what the window has left once everything above it,
 * the publish section and the footer have their room, so the page fits the screen without
 * scrolling. Its least height is the stylesheet's; below that the page scrolls.
 */
const main = ref<HTMLElement | null>(null)
const output = ref<HTMLElement | null>(null)
const mainHeight = ref(0)
function fitMain() {
  const box = main.value
  if (!box) return
  const frame = box.getBoundingClientRect()
  const above = frame.top + window.scrollY
  // from its lower edge to the end of the page: the publish section, the footer, the gaps
  const end = (document.querySelector('.app-footer') ?? output.value)?.getBoundingClientRect().bottom ?? frame.bottom
  const height = Math.max(0, Math.floor(window.innerHeight - above - (end - frame.bottom)))
  // a pixel either way is rounding, not a change worth laying the page out again for
  if (Math.abs(height - mainHeight.value) > 1) mainHeight.value = height
}
// whatever is above or below changes size: notices, the tabs wrapping, the publish section
const watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => fitMain())
watch(
  [main, output],
  () => {
    watcher?.disconnect()
    if (!main.value) return
    const page = main.value.closest('.view-page')
    if (page) for (const part of page.querySelectorAll(':scope > *, .convert-pane-bar, .convert-panes > *')) if (part !== main.value && !part.contains(main.value)) watcher?.observe(part)
    fitMain()
  },
  { flush: 'post' },
)
watch(() => [store.sheet?.problems.length, store.sheet?.previewError, store.sheets.length, fit.value, offered.value], () => void nextTick(fitMain))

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
  window.addEventListener('resize', placeOverlay)
  window.addEventListener('resize', fitMain)
  document.addEventListener('keydown', pressedEscape)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', clickedAway)
  window.removeEventListener('resize', placeOverlay)
  window.removeEventListener('resize', fitMain)
  watcher?.disconnect()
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

      <div v-if="offered" class="convert-fit is-ok convert-offer" role="status">
        <span class="icon"><i class="mdi mdi-file-tree-outline" /></span>
        <div>
          <p class="convert-fit-title">
            Your schema <strong>{{ offered.name }}</strong> reads the columns this worksheet has<template v-if="offered.description">: {{ offered.description }}</template>.
          </p>
          <p v-if="applyProblem" class="schema-identity-problem" role="alert">{{ applyProblem }}</p>
        </div>
        <span class="buttons are-small">
          <b-button type="is-primary" icon-left="check" :loading="applying" @click="useOffered">Use it</b-button>
          <b-button :disabled="applying" @click="declined.push(store.sheet.datasetId)">Not for this one</b-button>
        </span>
      </div>

      <div v-if="fit" class="convert-fit" :class="fit.compatible ? 'is-ok' : 'is-warning'" role="status">
        <span class="icon"><i class="mdi" :class="fit.compatible ? 'mdi-check-circle-outline' : 'mdi-alert-outline'" /></span>
        <div>
          <p class="convert-fit-title">
            <template v-if="fit.joins">{{ fit.compatible ? 'This sheet matches' : 'This sheet does not match' }} <strong>{{ fit.with.name }}</strong>, which its rows would be added to.</template>
            <template v-else-if="fit.with.kind === 'schema'">Read with the schema <strong>{{ fit.with.name }}</strong>{{ fit.compatible ? ', which fits it.' : ', which does not fit it entirely.' }}</template>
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
        <div class="convert-view-tabs tabs is-small is-boxed" role="tablist" aria-label="Shown below">
          <ul>
            <li v-for="v in VIEWS" :key="v.id" :class="{ 'is-active': view === v.id }">
              <a role="tab" :aria-selected="view === v.id" tabindex="0" @click="view = v.id" @keydown.enter.prevent="view = v.id" @keydown.space.prevent="view = v.id">
                <span class="icon is-small"><i class="mdi" :class="`mdi-${v.icon}`" /></span>
                <span>{{ v.label }}</span>
              </a>
            </li>
          </ul>
        </div>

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

        <span class="convert-pane-status"><PreviewStatus /></span>

        <div v-if="pane" ref="overlay" class="convert-pane-overlay" :class="`is-${pane}`" :style="{ left: `${overlayLeft}px` }" role="dialog" :aria-label="panes.find((p) => p.id === pane)?.label">
          <header class="convert-pane-header">
            <h3 class="convert-pane-title">{{ panes.find((p) => p.id === pane)?.label }}</h3>
            <b-button size="is-small" icon-left="close" aria-label="Close" @click="pane = ''" />
          </header>
          <GroupsPanel v-if="pane === 'groups'" />
          <FilterBuilder v-else-if="pane === 'filter'" />
          <SheetOptions v-else />
        </div>
        </div>

        <b-notification v-if="store.sheet.previewError" class="json-preview-error" type="is-danger" :closable="false" role="alert">{{ store.sheet.previewError }}</b-notification>
        <ul v-if="store.sheet.problems.length" class="json-preview-problems" role="alert">
          <li v-for="(p, i) in store.sheet.problems" :key="i">
            <a v-if="p.column" role="button" @click="store.editColumn(p.column)">{{ where(p) }}</a><strong v-else>{{ where(p) }}</strong>: {{ p.message }}
          </li>
        </ul>

        <div ref="main" class="convert-main" :style="mainHeight ? { height: `${mainHeight}px` } : undefined">
          <SheetTable v-show="view === 'sheet'" :key="store.sheet.datasetId" @groups="pane = 'groups'" />
          <JsonPreview v-if="view !== 'sheet'" :tab="view" />
        </div>
      </div>

      <div ref="output" class="convert-output">
        <EndpointPanel />
      </div>
    </template>
  </section>
</template>
