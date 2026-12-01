<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import CastFields from './CastFields.vue'
import SeparatorPicker from './SeparatorPicker.vue'
import InfoLabel from './InfoLabel.vue'
import { addGroup, columnPlacement, GROUP_KINDS, guessSeparator, JOIN_SEPARATORS, joinedColumns, keyPath, LIST_ITEM_FORMATS, LIST_SEPARATORS, nameField, newColumn, PART_SEPARATORS, partNames, pathProblem, rulePlacements, setGroup, setSplit, usesDecimalComma, type GroupKind } from '../lib/mapping'
import { DATE_MODES } from '../lib/mapping'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * Every setting of the column whose heading was clicked: the name or path it is output
 * under, in the box at the top and nowhere else, whether it is output at all, the group it belongs to, how its cells are read, its
 * default, and what the published endpoint may do with it. It is shown in an overlay
 * below the heading, by the sheet table.
 */
const emit = defineEmits<{ groups: []; close: [] }>()
const store = useWorkspaceStore()
const sheet = computed(() => store.sheet!)
const draft = computed(() => sheet.value.draft)

const info = computed(() => sheet.value.columns.find((c) => c.key === store.selectedColumn))
const column = computed(() => draft.value.columns.find((c) => c.source === store.selectedColumn))
const group = computed(() => draft.value.groups.find((g) => g.id === column.value?.groupId))
const position = computed(() => sheet.value.columns.findIndex((c) => c.key === store.selectedColumn))
/** The pattern rule that has this column, while it has no settings of its own. */
const rule = computed(() => rulePlacements(draft.value).get(store.selectedColumn))
const problems = computed(() => sheet.value.problems.filter((p) => p.column === store.selectedColumn))

/** The setting the title's box edits: the same one a double-click on the heading does. */
const titleField = computed(() => (column.value ? nameField(column.value, draft.value.groups) : null))
/** The name as stored: empty while the column keeps its own. */
const storedName = computed(() => (column.value && titleField.value ? column.value[titleField.value].trim() : ''))
/**
 * What the title's box holds: the output name, starting from the column's own. It is kept
 * apart from the stored name so that the box can be emptied while typing; the column's own
 * name, or nothing, is stored as no override at all.
 */
const nameText = ref('')
function showName() {
  nameText.value = storedName.value || (column.value?.source ?? '')
}
watch(() => store.selectedColumn, showName, { immediate: true })
// A rename made elsewhere (a double-click on the heading, the field below) is shown here too.
watch(storedName, (stored) => {
  const typed = nameText.value.trim()
  // Left alone when the box already says it: this is its own typing coming back.
  if ((typed === column.value?.source ? '' : typed) !== stored) showName()
})
function typeName(value: string) {
  nameText.value = value
  if (column.value && titleField.value) column.value[titleField.value] = value.trim() === column.value.source ? '' : value.trim()
}
/** An emptied box goes back to showing the column's own name once it is left. */
function leaveName() {
  if (!nameText.value.trim()) nameText.value = column.value?.source ?? ''
}
const outputNameError = computed(() => (storedName.value ? pathProblem(storedName.value, titleField.value === 'path') : null))
const renamed = computed(() => !!storedName.value)

/** The name box, which takes the keyboard as the settings open: renaming is the commonest change. */
const nameBox = ref<HTMLInputElement | null>(null)
onMounted(async () => {
  await nextTick()
  // not from under a rename already going on in the heading itself
  if (document.activeElement?.classList.contains('sheet-column-rename')) return
  nameBox.value?.focus({ preventScroll: true })
  nameBox.value?.select()
})

/**
 * The line this column gives in a row of the output, with the name as typed and a value
 * from the sheet: what the rename looks like before the preview catches up.
 */
const outputLine = computed(() => {
  if (!column.value || !info.value || column.value.exclude) return null
  const name = nameText.value.trim() || column.value.source
  const sample = info.value.samples[0]
  const value = sample === undefined ? '…' : JSON.stringify(sample)
  if (group.value?.kind === 'object') return { key: `${group.value.path}.${name}`, value }
  return { key: name, value }
})
/** What a name may hold, behind the ℹ beside the box: only where the name is a whole path. */
const nameNote = computed(() => (titleField.value === 'path' ? 'Dots nest it (size.width); a trailing [] adds it to a list (tags[]).' : ''))

/**
 * Whether the column holds dates or times as the spreadsheet stores them: detected as a
 * date or date-time, or showing times of day, which come through as text like 10:17:00.
 */
const holdsDates = computed(() => {
  if (!info.value) return false
  if (info.value.type === 'date' || info.value.type === 'datetime' || info.value.type === 'time') return true
  const samples = info.value.samples
  return samples.length > 0 && samples.every((s) => typeof s === 'string' && /^\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s))
})

const keyError = computed(() => (column.value ? (columnPlacement(column.value, draft.value.groups).problem ?? null) : null))

/** The group select's value while a pattern rule places the column. */
const RULE = 'rule'
/** What the rule nests the column in, as the group select names it: `food` for `food.group`, `sales` for `sales[de].value`. */
const ruleGroup = computed(() => {
  if (!rule.value || rule.value.exclude) return ''
  const path = rule.value.path
  const nested = path.includes('[') ? path.slice(0, path.indexOf('[')) : path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : ''
  return nested ? `${nested} (pattern rule ${rule.value.source})` : `Pattern rule ${rule.value.source}`
})

/** The group select's value: a group's id, nothing, or `new:<kind>` to make one for this column. */
const groupChoice = computed({
  get: () => column.value?.groupId || (ruleGroup.value ? RULE : ''),
  set: (value: string) => {
    if (!column.value || value === RULE) return
    if (value.startsWith('new:')) addGroup(draft.value, value.slice(4) as GroupKind, [column.value.source])
    else setGroup(draft.value, column.value.source, value)
  },
})

// ---- Splitting cells into a list ----

/** What "empty" covers for this column's type, for the switch that leaves empty values out. */
const emptyMeans = computed(() => {
  const kind = column.value?.cast.kind
  const without = column.value?.omitEmpty ? 'Such rows have no key for this column.' : 'Otherwise such rows have the key, with null or empty text.'
  if (kind === 'integer' || kind === 'number') return `Empty: a blank cell, or one that is not a number. ${without}`
  if (kind === 'boolean') return `Empty: a blank cell, or one that reads as neither yes nor no. ${without}`
  if (kind === 'datetime') return `Empty: a blank cell, or one that is not a date or time. ${without}`
  if (kind === 'list') return `Empty: a blank cell, or a list with nothing in it. ${without}`
  return `Empty: a blank cell or empty text. ${without}`
})

// ---- The primary key ----

/** The path this column goes by in the primary key, if it can be in one. */
const keyedAs = computed(() => (column.value ? keyPath(column.value, draft.value.groups) : null))
const inKey = computed({
  get: () => !!keyedAs.value && draft.value.primaryKey.includes(keyedAs.value),
  set: (on: boolean) => {
    const path = keyedAs.value
    if (!path) return
    const key = draft.value.primaryKey.filter((p) => p !== path)
    draft.value.primaryKey = on ? [...key, path] : key
  },
})
/** The rest of the key, for saying what this column joins. */
const keyNote = computed(() => {
  const others = draft.value.primaryKey.filter((p) => p !== keyedAs.value)
  const what = 'The primary key identifies a row. When more rows are added to this dataset later, a row with the same key is updated and any other is inserted.'
  if (!keyedAs.value) return `${what} A column in a list, or one left out, cannot be part of it.`
  if (!others.length) return `${what} Mark several columns to make a key of them together.`
  return `${what} The key ${inKey.value ? 'is this column with' : 'is now'} ${others.join(', ')}${inKey.value ? '' : '; this column would be added to it'}.`
})
// Renamed or moved while in the key: the key follows it to its new path.
watch(
  () => [store.selectedColumn, keyedAs.value] as const,
  ([source, now], [was, before]) => {
    if (source !== was || !before || before === now) return
    const at = draft.value.primaryKey.indexOf(before)
    if (at < 0) return
    const key = [...draft.value.primaryKey]
    if (now && !key.includes(now)) key[at] = now
    else key.splice(at, 1)
    draft.value.primaryKey = key
  },
)

/** The note behind the Group label: what a group is, or what choosing one does to a column a rule places. */
const groupNote = computed(() =>
  ruleGroup.value ? 'Placed by the pattern rule. Choosing a group here takes the column out of the rule.' : 'Put related columns together in a nested object or a list.',
)

const split = computed({
  get: () => column.value?.cast.kind === 'list',
  set: (on: boolean) => column.value && setSplit(column.value.cast, on, info.value?.samples),
})
/** The separator select's value: one of the named ones, or `other` for text typed below it. */
const OTHER = 'other'
const typingSeparator = ref(false)
const separatorChoice = computed({
  get: () => (!typingSeparator.value && LIST_SEPARATORS.some((s) => s.value === column.value?.cast.listSeparator) ? column.value!.cast.listSeparator : OTHER),
  set: (value: string) => {
    typingSeparator.value = value === OTHER
    if (column.value && value !== OTHER) column.value.cast.listSeparator = value
  },
})
watch(() => store.selectedColumn, () => (typingSeparator.value = false))
/** A sample cell that looks like a list, and what it would be split on: shown while splitting is off. */
const looksSplit = computed(() => {
  const samples = info.value?.samples ?? []
  const separator = guessSeparator(samples)
  const sample = separator ? samples.find((s) => typeof s === 'string' && s.includes(separator)) : undefined
  return separator && sample ? { separator, sample: String(sample) } : null
})
/** The note behind the split switch: a cell of this column that looks like a list, or what such cells look like. */
const splitNote = computed(() =>
  looksSplit.value ? `Cells here hold several values, such as ${looksSplit.value.sample}` : 'For cells that hold several values, such as a.pdf|b.pdf or north, south, east.',
)

/**
 * A cell and the list the preview made of it, taken from the rows the API returned so
 * that it shows what the endpoint will serve. Empty until the preview has caught up, and
 * for a column that is nested somewhere.
 */
const splitExample = computed(() => {
  const source = column.value?.source ?? ''
  const key = column.value?.path.trim() || source
  for (const [i, row] of sheet.value.sourceRows.entries()) {
    const cell = row[source]
    const list = sheet.value.rows[i]?.[key]
    if (typeof cell === 'string' && cell.trim() && Array.isArray(list)) return `${JSON.stringify(cell)} → ${JSON.stringify(list)}`
  }
  return ''
})

// ---- Joining other columns, and splitting into named parts ----

/** The column this one's cells are joined onto, if it is not output on its own. */
const joinedTo = computed(() => joinedColumns(draft.value).get(store.selectedColumn))
/** How the column that takes this one's cells is named in the output. */
const joinedToName = computed(() => joinedTo.value?.path.trim() || joinedTo.value?.source || '')

const joining = computed({
  get: () => !!column.value?.join.on,
  set: (on: boolean) => {
    if (!column.value) return
    column.value.join.on = on
    if (on) {
      // one or the other: a joined value is not split again
      column.value.parts.on = false
      if (column.value.cast.kind === 'list') setSplit(column.value.cast, false)
    }
  },
})
/** The columns that can still be joined to this one: the others, not left out and not joined already. */
const joinable = computed(() => {
  const taken = joinedColumns(draft.value)
  return sheet.value.columns.filter((c) => {
    if (c.key === column.value?.source || column.value?.join.with.includes(c.key)) return false
    const other = draft.value.columns.find((d) => d.source === c.key)
    return !other?.exclude && !taken.has(c.key) && !other?.join.on
  })
})
/** The select that adds a column to the join goes back to its prompt once it has. */
const joinPick = ref('')
function addJoined(key: string) {
  if (key && column.value && !column.value.join.with.includes(key)) column.value.join.with.push(key)
  nextTick(() => (joinPick.value = ''))
}
function removeJoined(key: string) {
  if (column.value) column.value.join.with = column.value.join.with.filter((k) => k !== key)
}
/** The one other column of a date and time join. */
const joinPartner = computed({
  get: () => column.value?.join.with[0] ?? '',
  set: (key: string) => {
    if (column.value) column.value.join.with = key ? [key] : []
  },
})
function setJoinMode(mode: 'text' | 'datetime') {
  if (!column.value) return
  column.value.join.mode = mode
  if (mode === 'datetime') column.value.join.with = column.value.join.with.slice(0, 1)
}

/** A row's own cells joined as the settings say, before the preview catches up. */
const joinExample = computed(() => {
  const join = column.value?.join
  if (!join?.on || !join.with.length || !column.value) return ''
  const row = sheet.value.sourceRows[0]
  if (!row) return ''
  const cells = [column.value.source, ...join.with].map((key) => (row[key] === null || row[key] === undefined ? '' : String(row[key])))
  // what the API made of the row, once the preview has caught up
  const made = sheet.value.rows[0]?.[column.value.path.trim() || column.value.source]
  if (join.mode === 'datetime') return `${cells.map((c) => JSON.stringify(c)).join(' + ')} → ${typeof made === 'string' && /^\d{4}-\d\d-\d\d/.test(made) ? JSON.stringify(made) : 'one date and time'}`
  const kept = join.keepEmpty ? cells : cells.filter((c) => c.trim())
  return `${cells.map((c) => JSON.stringify(c)).join(' + ')} → ${JSON.stringify(kept.join(join.separator))}`
})

const namingParts = computed({
  get: () => !!column.value?.parts.on,
  set: (on: boolean) => {
    if (!column.value) return
    column.value.parts.on = on
    if (on) {
      column.value.join.on = false
      if (column.value.cast.kind === 'list') setSplit(column.value.cast, false)
      // a separator the cells already use, and names to start from
      const samples = (info.value?.samples ?? []).filter((s): s is string => typeof s === 'string')
      const found = PART_SEPARATORS.map((s) => s.value).find((s) => s !== ' ' && s !== ',' && samples.some((t) => t.includes(s)))
      if (!column.value.parts.names.trim()) column.value.parts.separator = found ?? (samples.some((t) => t.includes(',')) ? ',' : samples.some((t) => t.trim().includes(' ')) ? ' ' : ',')
    }
  },
})
const partsProblem = computed(() => {
  if (!column.value?.parts.on) return null
  const names = partNames(column.value.parts)
  if (!names.length) return 'Name the parts in order, with spaces between: width height'
  const bad = names.find((name) => !/^[A-Za-z0-9_]+$/.test(name))
  if (bad) return `"${bad}" must use only letters, digits and underscores.`
  const twice = names.find((name, i) => names.indexOf(name) !== i)
  return twice ? `"${twice}" is used twice.` : null
})
/** A cell of this column and the object its parts make, before the preview catches up. */
const partsExample = computed(() => {
  const parts = column.value?.parts
  const names = parts ? partNames(parts) : []
  const sample = (info.value?.samples ?? []).find((s): s is string => typeof s === 'string' && !!s.trim())
  if (!parts?.on || !names.length || !sample || !parts.separator) return ''
  // the object the API made of a cell, once the preview has caught up: its parts are read as the type chosen
  const source = column.value?.source ?? ''
  for (const [i, row] of sheet.value.sourceRows.entries()) {
    const made = sheet.value.rows[i]?.[column.value?.path.trim() || source]
    if (typeof row[source] === 'string' && made && typeof made === 'object' && !Array.isArray(made) && names.every((name) => name in made)) return `${JSON.stringify(row[source])} → ${JSON.stringify(made)}`
  }
  const pieces = sample.split(parts.separator)
  const last = pieces.slice(names.length - 1).join(parts.separator)
  const made = names.map((name, i) => `"${name}": ${JSON.stringify(i === names.length - 1 ? last : (pieces[i] ?? null))}`)
  return `${JSON.stringify(sample)} → { ${made.join(', ')} }`
})

function step(by: number) {
  const next = sheet.value.columns[position.value + by]
  if (next) store.selectedColumn = next.key
}

function resetColumn() {
  if (column.value) Object.assign(column.value, newColumn(column.value.source))
}

const KEY_EXAMPLE = '{"type":"array","container":"sales","identifier":2024,"key_field":"year","next":"amount"}'
</script>

<template>
  <div class="column-editor">
    <p v-if="!column || !info" class="column-editor-empty">
      <span class="icon"><i class="mdi mdi-table-column" /></span>
      Click a column heading in the table above to rename it, change how its cells are read, or leave it out.
    </p>

    <template v-else>
      <header class="column-editor-header">
        <span class="column-editor-letter">{{ info.letter }}</span>
        <h3 class="column-editor-title">
          <input
            v-if="titleField"
            ref="nameBox"
            :value="nameText"
            class="column-editor-name"
            @input="typeName(($event.target as HTMLInputElement).value)"
            @blur="leaveName"
            :class="{ 'is-invalid': !!outputNameError }"
            type="text"
            spellcheck="false"
            :placeholder="rule && !rule.exclude ? rule.path : info.key"
            :disabled="!!column.rawKey.trim()"
            :aria-label="`Output name for ${info.key}`"
            :aria-invalid="!!outputNameError"
            title="The name this column has in the output"
          />
          <template v-else>{{ info.key }}</template>
        </h3>
        <span class="column-editor-nav buttons are-small has-addons">
          <b-button icon-left="chevron-left" aria-label="Previous column" :disabled="position <= 0" @click="step(-1)" />
          <b-button icon-left="chevron-right" aria-label="Next column" :disabled="position >= sheet.columns.length - 1" @click="step(1)" />
        </span>
        <b-button class="column-editor-close" size="is-small" icon-left="close" aria-label="Close the column's settings" @click="emit('close')" />
      </header>
      <!-- What the name gives and what the column holds; hovering over it says what a name may be. -->
      <InfoLabel class="column-editor-about" :info="nameNote">
        <span class="column-editor-about-lines">
          <span v-if="titleField && (outputLine || outputNameError)" class="column-editor-output" :class="{ 'is-invalid': !!outputNameError }">
            <span v-if="outputNameError" class="column-editor-name-hint">{{ outputNameError }}</span>
            <code v-else-if="outputLine" class="column-editor-line">"{{ outputLine.key }}": {{ outputLine.value }}</code>
          </span>
          <span class="column-editor-samples">
            <template v-if="renamed">Column <strong>{{ info.key }}</strong> · </template>Detected as <strong>{{ info.type }}</strong>
            <template v-if="info.samples.length"> · {{ info.samples.map((s) => JSON.stringify(s)).join(', ') }}</template>
          </span>
        </span>
      </InfoLabel>

      <b-notification v-for="(p, i) in problems" :key="i" class="column-editor-problem" type="is-danger" :closable="false" role="alert">{{ p.message }}</b-notification>

      <div v-if="rule" class="column-editor-rule">
        <span class="icon is-small"><i class="mdi" :class="rule.exclude ? 'mdi-eye-off-outline' : 'mdi-code-braces'" /></span>
        <p>
          <template v-if="rule.exclude">Left out by the pattern rule <code>{{ rule.source }}</code>.</template>
          <template v-else>
            Output as <code>{{ rule.path }}</code> by the pattern rule <code>{{ rule.source }}</code> → <code>{{ rule.target }}</code>.
          </template>
          A change to the settings below gives this column a place of its own, and the rule then passes it by.
        </p>
        <b-button size="is-small" icon-left="arrow-right" @click="emit('groups')">Edit rule</b-button>
      </div>


      <div v-if="joinedTo" class="column-editor-rule">
        <span class="icon is-small"><i class="mdi mdi-link-variant" /></span>
        <p>
          Joined onto <code>{{ joinedToName }}</code>, so it is not output on its own. Its settings below take effect once it is no longer joined, or is kept as well.
        </p>
        <b-button size="is-small" icon-left="arrow-right" @click="store.selectedColumn = joinedTo.source">Edit join</b-button>
      </div>

      <!-- Whether the column is output at all, whether a row without a value has it, and whether it identifies the row. -->
      <div class="column-editor-switches">
        <b-switch :model-value="!column.exclude" size="is-small" @update:model-value="column.exclude = !$event">
          <InfoLabel text="Keep" info="Include this column in the output" />
        </b-switch>
        <b-switch v-model="column.omitEmpty" size="is-small" :disabled="column.exclude || !!column.defaultValue.trim()">
          <InfoLabel text="Skip if empty" :info="`Leave out of rows where it is empty. ${column.defaultValue.trim() ? 'Never empty here: the default fills in.' : emptyMeans}`" />
        </b-switch>
        <b-switch v-if="store.canLink" v-model="inKey" class="column-editor-key" :class="{ 'is-on': inKey }" size="is-small" :disabled="column.exclude || !keyedAs">
          <InfoLabel :info="keyNote"><span class="icon is-small"><i class="mdi mdi-key-variant" /></span> Primary key</InfoLabel>
        </b-switch>
      </div>

      <fieldset class="column-editor-fields" :disabled="column.exclude">
        <b-field>
          <template #label><InfoLabel text="Group" :info="groupNote" /></template>
          <b-field>
            <b-select v-model="groupChoice" size="is-small" expanded>
              <option v-if="ruleGroup" :value="RULE">{{ ruleGroup }}</option>
              <option v-else value="">Not in a group</option>
              <option v-for="g in draft.groups" :key="g.id" :value="g.id">{{ g.path }} ({{ GROUP_KINDS.find((k) => k.value === g.kind)?.label.toLowerCase() }})</option>
              <option v-for="kind in GROUP_KINDS" :key="kind.value" :value="`new:${kind.value}`">New {{ kind.label.toLowerCase() }}…</option>
            </b-select>
            <p v-if="group || ruleGroup" class="control"><b-button size="is-small" icon-left="arrow-right" @click="emit('groups')">{{ group ? 'Edit group' : 'Edit rule' }}</b-button></p>
          </b-field>
        </b-field>

        <b-field v-if="group?.kind === 'records'" class="column-editor-record" grouped>
          <b-field :label="`This item's ${group.keyField || 'key'}`" expanded><b-input v-model="column.itemId" size="is-small" :placeholder="column.source" spellcheck="false" /></b-field>
          <b-field label="Value goes in" expanded><b-input v-model="column.leaf" size="is-small" placeholder="value" spellcheck="false" /></b-field>
        </b-field>
        <p v-else-if="group && group.kind !== 'object'" class="column-editor-note">Its value is added to the list <code>{{ group.path }}</code>.</p>

        <div class="column-editor-split" :class="{ 'is-on': split }">
          <b-switch v-model="split" size="is-small" :disabled="joining || namingParts"><InfoLabel text="Split each cell into a list" :info="splitNote" /></b-switch>
          <template v-if="split">
            <b-field class="column-editor-split-options" grouped>
              <b-field label="Split on">
                <b-select v-model="separatorChoice" size="is-small">
                  <option v-for="s in LIST_SEPARATORS" :key="s.value" :value="s.value">{{ s.label }}</option>
                  <option :value="OTHER">Other…</option>
                </b-select>
              </b-field>
              <b-field v-if="separatorChoice === OTHER" label="Separator">
                <b-input v-model="column.cast.listSeparator" class="cast-separator" size="is-small" placeholder="::" spellcheck="false" aria-label="Separator" />
              </b-field>
              <b-field label="Read each item as" expanded>
                <b-select v-model="column.cast.listOf" size="is-small" expanded>
                  <option v-for="item in LIST_ITEM_FORMATS" :key="item.value" :value="item.value">{{ item.label }}</option>
                </b-select>
              </b-field>
            </b-field>
            <p v-if="splitExample" class="column-editor-split-hint">{{ splitExample }}</p>
          </template>
        </div>

        <div class="column-editor-split" :class="{ 'is-on': joining }">
          <b-switch v-model="joining" size="is-small" :disabled="split || !!joinedTo">
            <InfoLabel text="Join other columns to this one" info="For a name in several columns, or a date in one and its time in another. The value is output under this column's name." />
          </b-switch>
          <template v-if="joining">
            <b-field class="column-editor-split-options" label="Join as">
              <b-select :model-value="column.join.mode" size="is-small" expanded @update:model-value="setJoinMode($event)">
                <option value="text">Text, one cell after another</option>
                <option value="datetime">A date and a time, as one date and time</option>
              </b-select>
            </b-field>
            <b-field v-if="column.join.mode === 'datetime'">
              <template #label><InfoLabel text="The other column" info="Either column may hold the date. Times are read as typed: 17:45, 5:45 PM, 3pm, 11.47. A date with no time is midnight." /></template>
              <b-select v-model="joinPartner" size="is-small" expanded>
                <option value="">Choose a column…</option>
                <option v-if="joinPartner" :value="joinPartner">{{ joinPartner }}</option>
                <option v-for="c in joinable" :key="c.key" :value="c.key">{{ c.key }}</option>
              </b-select>
            </b-field>
            <template v-else>
              <b-field>
                <template #label><InfoLabel text="Then these columns, in order" info="Their cells follow this column's own." /></template>
                <div class="column-editor-joined">
                  <span v-for="key in column.join.with" :key="key" class="tag is-light">
                    {{ key }}
                    <button type="button" class="delete is-small" :aria-label="`Stop joining ${key}`" @click="removeJoined(key)" />
                  </span>
                  <b-select v-model="joinPick" size="is-small" aria-label="Add a column to the join" @update:model-value="addJoined($event)">
                    <option value="">Add a column…</option>
                    <option v-for="c in joinable" :key="c.key" :value="c.key">{{ c.key }}</option>
                  </b-select>
                </div>
              </b-field>
              <b-field class="column-editor-split-options" grouped>
                <SeparatorPicker v-model="column.join.separator" :options="JOIN_SEPARATORS" label="Put between them" :reset-key="store.selectedColumn" />
              </b-field>
              <b-switch v-model="column.join.keepEmpty" class="column-editor-join-switch" size="is-small">
                <InfoLabel text="Keep the place of empty cells" info="Otherwise an empty cell is passed over, so that Ada and Lovelace with nothing between them are Ada Lovelace." />
              </b-switch>
            </template>
            <b-switch v-model="column.join.keepSources" class="column-editor-join-switch" size="is-small">
              <InfoLabel text="Output the other columns too" info="Otherwise they are only part of the joined value." />
            </b-switch>
            <p v-if="joinExample" class="column-editor-split-hint">{{ joinExample }}</p>
          </template>
        </div>

        <div class="column-editor-split" :class="{ 'is-on': namingParts }">
          <b-switch v-model="namingParts" size="is-small" :disabled="split || joining">
            <InfoLabel text="Split each cell into named parts" info="For cells that hold a fixed set of values, such as 1024x800 as a width and a height. The parts become an object under this column's name." />
          </b-switch>
          <template v-if="namingParts">
            <b-field class="column-editor-split-options" :type="partsProblem ? 'is-danger' : undefined" :message="partsProblem ?? undefined">
              <template #label><InfoLabel text="Names of the parts" info="In order, with spaces between. The last name takes whatever is left of the cell." /></template>
              <b-input v-model="column.parts.names" size="is-small" placeholder="width height" spellcheck="false" />
            </b-field>
            <b-field class="column-editor-split-options" grouped>
              <SeparatorPicker v-model="column.parts.separator" :options="PART_SEPARATORS" label="Split on" :reset-key="store.selectedColumn" />
            </b-field>
            <p v-if="partsExample" class="column-editor-split-hint">{{ partsExample }}</p>
            <p class="column-editor-split-hint">Each part is read as chosen below.</p>
          </template>
        </div>

        <CastFields v-if="!split" :cast="column.cast" without-list />

        <b-field v-if="column.cast.kind === 'auto' && (holdsDates || column.datetime || (joining && column.join.mode === 'datetime'))" >
          <template #label><InfoLabel text="Date and time cells" info="Applies to cells the spreadsheet stores as real dates." /></template>
          <b-select v-model="column.datetime" size="is-small" expanded>
            <option value="">As the sheet's setting</option>
            <option v-for="mode in DATE_MODES" :key="mode.value" :value="mode.value">{{ mode.label }} ({{ mode.example }})</option>
          </b-select>
        </b-field>
        <b-field v-if="usesDecimalComma(column.cast)" >
          <template #label><InfoLabel text="Decimal comma" info="Whether 1.234,5 means one thousand two hundred and thirty-four and a half." /></template>
          <b-select v-model="column.decimalComma" size="is-small" expanded>
            <option value="">As the sheet's setting</option>
            <option value="yes">Yes: 1.234,5</option>
            <option value="no">No: 1,234.5</option>
          </b-select>
        </b-field>



        <b-field>
          <template #label><InfoLabel text="Default" info="Used where a cell is empty." /></template>
          <b-input v-model="column.defaultValue" size="is-small" placeholder="none" />
        </b-field>

        <div class="column-editor-flags">
          <b-switch v-model="column.required" size="is-small">
            <InfoLabel text="Required" info="Rows without a value are imported but flagged invalid, and hidden from queries." />
          </b-switch>
          <b-switch v-model="column.filterable" size="is-small">
            <InfoLabel text="Filterable" info="The endpoint's ?filter= may test this field." />
          </b-switch>
          <b-switch v-model="column.sortable" size="is-small">
            <InfoLabel text="Sortable" info="The endpoint's ?sort= may order rows by this field." />
          </b-switch>
          <b-switch v-model="column.searchable" size="is-small">
            <InfoLabel text="Searchable" info="Included in the endpoint's full-text search (?q=)." />
          </b-switch>
        </div>

        <b-field>
          <template #label><InfoLabel text="Description" info="Kept in the endpoint's schema." /></template>
          <b-input v-model="column.description" size="is-small" />
        </b-field>

        <b-collapse class="column-editor-advanced" animation="slide" :model-value="!!column.rawKey.trim()">
          <template #trigger="{ open }">
            <a class="column-editor-advanced-toggle" role="button">{{ open ? 'Hide' : 'Show' }} advanced placement</a>
          </template>
          <b-field
            :type="keyError ? 'is-danger' : undefined"
            :message="keyError ?? undefined"
          >
            <template #label>
              <InfoLabel text="Key segment (JSON)" info="A key segment tree of the core library: object, array, inner_object, plain_array. It overrides the name and group above." />
            </template>
            <b-input v-model="column.rawKey" type="textarea" size="is-small" rows="3" :placeholder="KEY_EXAMPLE" spellcheck="false" />
          </b-field>
        </b-collapse>
      </fieldset>

      <div class="column-editor-actions buttons are-small">
        <b-button icon-left="restore" @click="resetColumn">Reset this column</b-button>
      </div>
    </template>
  </div>
</template>
