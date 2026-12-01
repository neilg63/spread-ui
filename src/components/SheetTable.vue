<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ColumnEditor from './ColumnEditor.vue'
import { addGroup, castLabel, columnTarget, GROUP_KINDS, isCustomised, joinedColumns, keyPath, nameField, pathProblem, rulePlacements, setExcluded, type GroupKind } from '../lib/mapping'
import { usePreferencesStore } from '../stores/preferences'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * The first rows of the worksheet as they were read. Clicking anywhere on a column heading
 * opens that column's settings in an overlay just below it, and clicking it again closes
 * them; the heading shows what has been set, and a key where the column is part of the primary key: the output name where it differs, the cast,
 * the group. Double-clicking the name renames the column in place.
 * The eye on a heading leaves that column out of the output or puts it back. Ticking
 * headings offers to leave those columns out together, or to group them.
 */
const emit = defineEmits<{ groups: [] }>()
const store = useWorkspaceStore()
const prefs = usePreferencesStore()
const sheet = computed(() => store.sheet!)

/** The sizes on offer, with the one in use among them even if the API no longer lists it. */
const sizes = computed(() => [...new Set([...store.previewSizes, prefs.previewRows])].sort((a, b) => a - b))

/** What pattern rules do with the columns that have no settings of their own. */
const ruled = computed(() => rulePlacements(sheet.value.draft))

/** The columns whose cells are joined onto another column's, and so are not output on their own. */
const joined = computed(() => joinedColumns(sheet.value.draft))

const headings = computed(() =>
  sheet.value.columns.map((info) => {
    const joinedTo = joined.value.get(info.key)
    const draft = sheet.value.draft.columns.find((c) => c.source === info.key)
    const group = draft?.groupId ? sheet.value.draft.groups.find((g) => g.id === draft.groupId) : undefined
    const rule = ruled.value.get(info.key)
    const target = rule && !rule.exclude ? rule.path : draft ? columnTarget(draft, sheet.value.draft.groups) : info.key
    return {
      info,
      excluded: !!draft?.exclude || !!rule?.exclude,
      byRule: !!rule?.exclude,
      ruled: !!rule && !rule.exclude,
      joinedTo: joinedTo ? joinedTo.path.trim() || joinedTo.source : '',
      customised: !!draft && isCustomised(draft, sheet.value.draft.groups),
      target: target === info.key ? '' : target,
      type: (draft && castLabel(draft.cast)) || info.type,
      cast: !!draft && draft.cast.kind !== 'auto',
      // read as a number, by its own setting or as detected: its cells line up on the right
      // whatever each one holds, a number kept as text in the sheet included
      numeric: draft && draft.cast.kind !== 'auto' ? draft.cast.kind === 'integer' || draft.cast.kind === 'number' : info.type === 'integer' || info.type === 'number',
      groupIndex: group ? sheet.value.draft.groups.indexOf(group) % 6 : -1,
      problem: sheet.value.problems.some((p) => p.column === info.key),
      // by its own path, or the column's name where it has no settings of its own
      keyed: store.canLink && sheet.value.draft.primaryKey.includes(rule ? (rule.exclude ? '' : rule.path) : draft ? (keyPath(draft, sheet.value.draft.groups) ?? '') : info.key),
    }
  }),
)

/** The column being renamed in place (its natural key), what has been typed, and what is wrong with it. */
const renaming = ref('')
const typed = ref('')
const renameProblem = computed(() => (typed.value.trim() ? pathProblem(typed.value) : null))

function draftOf(source: string) {
  return sheet.value.draft.columns.find((c) => c.source === source)
}

/** Where a rename is written, if the name can be changed here at all: the rest are edited below. */
function renameField(source: string): 'path' | 'leaf' | null {
  const draft = draftOf(source)
  return draft && store.canCustomise ? nameField(draft, sheet.value.draft.groups) : null
}

async function startRename(source: string, event: Event) {
  store.editColumn(source)
  const field = renameField(source)
  if (!field) return
  typed.value = draftOf(source)![field].trim() || source
  renaming.value = source
  const cell = (event.currentTarget as HTMLElement).closest('th')
  await nextTick()
  const input = cell?.querySelector<HTMLInputElement>('.sheet-column-rename')
  input?.focus()
  input?.select()
}

/** Keeps the typed name, unless it is not a valid one: then the box stays open on it. */
function commitRename() {
  const source = renaming.value
  const field = renameField(source)
  if (!source || !field) return cancelRename()
  if (renameProblem.value) return
  const name = typed.value.trim()
  // The column's own name is the default, which the mapping leaves unsaid.
  draftOf(source)![field] = name === source ? '' : name
  renaming.value = ''
}

function cancelRename() {
  renaming.value = ''
}

/** Leaving the box keeps a valid name and drops an invalid one. */
function leaveRename() {
  if (renameProblem.value) cancelRename()
  else commitRename()
}

function show(value: unknown): string {
  if (value === null || value === undefined) return ''
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

function group(kind: GroupKind) {
  // In sheet order, whatever order they were ticked in.
  const sources = sheet.value.columns.map((c) => c.key).filter((key) => store.checkedColumns.includes(key))
  addGroup(sheet.value.draft, kind, sources)
  store.checkedColumns = []
  emit('groups')
}

/** The ticked columns, and whether every one of them is already left out. */
const ticked = computed(() => headings.value.filter((h) => store.checkedColumns.includes(h.info.key)))
const tickedAreOut = computed(() => ticked.value.length > 0 && ticked.value.every((h) => h.excluded))
const leftOut = computed(() => headings.value.filter((h) => h.excluded && !h.byRule).map((h) => h.info.key))

function toggle(source: string, excluded: boolean) {
  setExcluded(sheet.value.draft, [source], !excluded)
}

function excludeTicked() {
  setExcluded(sheet.value.draft, store.checkedColumns, !tickedAreOut.value)
  store.checkedColumns = []
}

// ---- The column's settings, below its heading ----

const panel = ref<HTMLElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
const overlay = ref<HTMLElement | null>(null)
/** Where the overlay sits in the panel. */
const overlayAt = ref({ left: 0, top: 0 })
const editing = computed(() => store.editorOpen && !!store.selectedColumn && store.canCustomise)

/**
 * Puts the overlay under the heading of the column it edits: its left edge on the
 * column's, moved left as far as it takes for its right edge to stay within the last
 * column, and within the part of the table on show.
 */
function placeOverlay() {
  const heading = scroller.value?.querySelector<HTMLElement>('th.sheet-column.is-current')
  const table = scroller.value?.querySelector<HTMLElement>('table')
  if (!panel.value || !scroller.value || !overlay.value || !heading || !table) return
  const within = panel.value.getBoundingClientRect()
  const shown = scroller.value.getBoundingClientRect()
  const column = heading.getBoundingClientRect()
  const right = Math.min(table.getBoundingClientRect().right, shown.left + scroller.value.clientWidth)
  const width = overlay.value.offsetWidth
  const left = Math.max(shown.left, Math.min(column.left, right - width))
  overlayAt.value = { left: Math.round(left - within.left), top: Math.round(column.bottom - within.top) }
}

/** Brings the column into view, then the overlay to it. */
async function showOverlay() {
  await nextTick()
  if (!editing.value) return
  const box = scroller.value
  const heading = box?.querySelector<HTMLElement>('th.sheet-column.is-current')
  if (box && heading) {
    // sideways only, and clear of the row numbers, which stay put over the columns
    const shown = box.getBoundingClientRect()
    const column = heading.getBoundingClientRect()
    const start = shown.left + (box.querySelector<HTMLElement>('th.sheet-row-number')?.offsetWidth ?? 0)
    const end = shown.left + box.clientWidth
    if (column.left < start) box.scrollLeft -= start - column.left
    else if (column.right > end) box.scrollLeft += Math.min(column.right - end, column.left - start)
  }
  placeOverlay()
}
watch([editing, () => store.selectedColumn], showOverlay)

/** A click away from the overlay and the headings closes it. */
function clickedAway(event: MouseEvent) {
  if (!editing.value) return
  const target = event.target as HTMLElement | null
  // gone from the page by now: something in the overlay that its own click removed
  if (!target?.isConnected) return
  if (overlay.value?.contains(target) || target.closest('th.sheet-column')) return
  store.editorOpen = false
}

function pressedEscape(event: KeyboardEvent) {
  if (event.key === 'Escape' && editing.value && !renaming.value) store.editorOpen = false
}

onMounted(() => {
  window.addEventListener('resize', placeOverlay)
  document.addEventListener('mousedown', clickedAway)
  document.addEventListener('keydown', pressedEscape)
  showOverlay()
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', placeOverlay)
  document.removeEventListener('mousedown', clickedAway)
  document.removeEventListener('keydown', pressedEscape)
})

function editGroups() {
  store.editorOpen = false
  emit('groups')
}

const summary = computed(() => {
  const s = sheet.value
  const shown = s.sourceRows.length < s.rowCount ? `first ${s.sourceRows.length} of ${s.rowCount} rows` : `${s.rowCount} ${s.rowCount === 1 ? 'row' : 'rows'}`
  const out = headings.value.filter((h) => h.excluded).length
  return `${s.columns.length} columns${out ? ` (${out} left out)` : ''} · ${shown} · ${s.headerRow ? `header on row ${s.headerRow}` : 'no header row'}`
})
</script>

<template>
  <div ref="panel" class="sheet-table-panel">
    <div class="sheet-table-toolbar">
      <span class="sheet-table-summary">{{ summary }}</span>
      <label class="sheet-table-size">
        Preview
        <span class="select is-small">
          <select v-model.number="prefs.previewRows" aria-label="Rows to preview">
            <option v-for="n in sizes" :key="n" :value="n">{{ n }} rows</option>
          </select>
        </span>
      </label>
      <span v-if="!store.canCustomise" class="sheet-table-hint">Columns keep their names and detected types.</span>
      <span v-else-if="!store.checkedColumns.length" class="sheet-table-hint">
        <span class="icon is-small"><i class="mdi mdi-cursor-default-click-outline" /></span>
        Click a heading for its column's settings, and again to close them; double-click the name to rename it. The eye leaves a column out. Tick columns to leave out or
        group several.
        <b-button v-if="leftOut.length" class="sheet-table-restore" size="is-small" icon-left="eye-outline" @click="setExcluded(sheet.draft, leftOut, false)">
          Put {{ leftOut.length === 1 ? 'it' : `all ${leftOut.length}` }} back
        </b-button>
      </span>
      <span v-else class="sheet-table-group-actions buttons are-small">
        <span class="sheet-table-group-label">{{ store.checkedColumns.length === 1 ? '1 column' : `${store.checkedColumns.length} columns` }}:</span>
        <b-button :icon-left="tickedAreOut ? 'eye-outline' : 'eye-off-outline'" @click="excludeTicked">{{ tickedAreOut ? 'Put back' : 'Leave out' }}</b-button>
        <template v-if="store.checkedColumns.length > 1">
          <span class="sheet-table-group-label">or group as</span>
          <b-tooltip v-for="kind in GROUP_KINDS" :key="kind.value" :label="kind.blurb" position="is-bottom" multilined>
            <b-button :icon-left="kind.icon" @click="group(kind.value)">{{ kind.label }}</b-button>
          </b-tooltip>
        </template>
        <b-button icon-left="close" aria-label="Clear the ticked columns" @click="store.checkedColumns = []" />
      </span>
    </div>

    <div ref="scroller" class="sheet-table-scroll" tabindex="0" role="region" aria-label="Worksheet preview" @scroll.passive="placeOverlay">
      <table class="sheet-table table is-narrow is-hoverable">
        <thead>
          <tr>
            <th class="sheet-row-number" scope="col"><span class="is-sr-only">Row</span></th>
            <th
              v-for="h in headings"
              :key="h.info.key"
              scope="col"
              class="sheet-column"
              :class="[
                {
                  'is-current': store.selectedColumn === h.info.key,
                  'is-excluded': h.excluded,
                  'is-customised': h.customised,
                  'has-problem': h.problem,
                  'is-grouped': h.groupIndex >= 0,
                  'is-ruled': h.ruled,
                  'is-key': h.keyed,
                },
                h.groupIndex >= 0 ? `is-group-${h.groupIndex}` : '',
                { 'is-clickable': store.canCustomise },
              ]"
              @click="store.canCustomise && store.editColumn(h.info.key, true)"
            >
              <div class="sheet-column-top">
                <input v-if="store.canCustomise" v-model="store.checkedColumns" class="sheet-column-check" type="checkbox" :value="h.info.key" :aria-label="`Tick ${h.info.key}`" title="Tick to leave out or group with others" @click.stop />
                <span class="sheet-column-letter">{{ h.info.letter }}</span>
                <span v-if="h.keyed" class="sheet-column-key" :title="sheet.draft.primaryKey.length > 1 ? `Part of the primary key: ${sheet.draft.primaryKey.join(' + ')}` : 'The primary key'">
                  <i class="mdi mdi-key-variant" aria-hidden="true" /><span class="is-sr-only">Primary key</span>
                </span>
                <span class="sheet-column-type" :class="{ 'is-cast': h.cast }">{{ h.type }}</span>
                <span v-if="h.problem" class="sheet-column-problem icon is-small" title="This column's settings have a problem"><i class="mdi mdi-alert-circle" /></span>
                <button
                  v-if="store.canCustomise"
                  type="button"
                  class="sheet-column-eye"
                  :disabled="h.byRule"
                  :aria-pressed="h.excluded"
                  :aria-label="h.excluded ? `Put ${h.info.key} back` : `Leave ${h.info.key} out`"
                  :title="h.byRule ? 'Left out by a pattern rule' : h.excluded ? 'Put this column back' : 'Leave this column out'"
                  @click.stop="toggle(h.info.key, h.excluded)"
                >
                  <i class="mdi" :class="h.excluded ? 'mdi-eye-off-outline' : 'mdi-eye-outline'" />
                </button>
              </div>
              <input
                v-if="renaming === h.info.key"
                v-model="typed"
                class="sheet-column-rename"
                :class="{ 'is-invalid': !!renameProblem }"
                type="text"
                spellcheck="false"
                :aria-label="`Output name for ${h.info.key}`"
                :aria-invalid="!!renameProblem"
                :title="renameProblem ?? 'Enter to keep, Esc to cancel'"
                @click.stop
                @dblclick.stop
                @keydown.enter.prevent="commitRename"
                @keydown.esc.prevent="cancelRename"
                @blur="leaveRename"
              />
              <button
                v-else
                type="button"
                class="sheet-column-button"
                :disabled="!store.canCustomise"
                :aria-expanded="store.editorOpen && store.selectedColumn === h.info.key"
                :title="renameField(h.info.key) ? 'Double-click to rename' : undefined"
                @click.stop="store.editColumn(h.info.key, true)"
                @dblclick.stop="startRename(h.info.key, $event)"
                @keydown.f2.prevent="startRename(h.info.key, $event)"
              >
                <span class="sheet-column-name">{{ h.info.key }}</span>
                <span v-if="h.excluded" class="sheet-column-target">left out</span>
                <span v-else-if="h.joinedTo" class="sheet-column-target"><span aria-hidden="true">+ </span>joined to {{ h.joinedTo }}</span>
                <span v-else-if="h.target" class="sheet-column-target"><span aria-hidden="true">→ </span><span class="is-sr-only">output as </span>{{ h.target }}</span>
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, r) in sheet.sourceRows" :key="r">
            <th class="sheet-row-number" scope="row">{{ sheet.dataStart + r }}</th>
            <td v-for="h in headings" :key="h.info.key" class="sheet-cell" :class="{ 'is-excluded': h.excluded, 'is-current': store.selectedColumn === h.info.key, 'is-number': h.numeric || typeof row[h.info.key] === 'number' }">
              {{ show(row[h.info.key]) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      v-if="editing"
      ref="overlay"
      class="column-overlay"
      role="dialog"
      :aria-label="`Settings for column ${store.selectedColumn}`"
      :style="{ left: `${overlayAt.left}px`, top: `${overlayAt.top}px` }"
    >
      <ColumnEditor @groups="editGroups" @close="store.editorOpen = false" />
    </div>
  </div>
</template>
