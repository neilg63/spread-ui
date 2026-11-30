<script setup lang="ts">
import { computed } from 'vue'
import OptionalNumber from './OptionalNumber.vue'
import SchemaIdentity from './SchemaIdentity.vue'
import SchemaPicker from './SchemaPicker.vue'
import { DATE_MODES } from '../lib/mapping'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * The schema's settings that are not about one column: its name and description, a way
 * to use another schema in its place, how a worksheet is read into it (where the header
 * and the data are, how numbers and dates are written) and what the output keeps.
 */
const store = useWorkspaceStore()
const sheet = computed(() => store.sheet!)
const draft = computed(() => sheet.value.draft)
const source = computed(() => draft.value.source)

const COLUMN_NAMES = [
  { value: 'header', label: 'Header text (letters for blank headers)' },
  { value: 'header_numbered', label: 'Header text (c01, c02 for blank headers)' },
  { value: 'a1', label: 'Column letters: a, b, c' },
  { value: 'numbered', label: 'Column numbers: c01, c02' },
]
const columnNames = computed(() => store.options?.column_names ?? COLUMN_NAMES)
/** The sheet-wide date styles: the same five as a column's, without the cast. */
const dateStyles = [
  { value: 'full', label: 'Date and time' },
  { value: 'simple', label: 'Date and time, plain' },
  { value: 'date', label: 'Date only' },
  { value: 'time', label: 'Time of day' },
  { value: 'hm', label: 'Hours and minutes' },
].map((style) => ({ ...style, example: store.options?.datetime_styles.find((s) => s.value === style.value)?.example ?? DATE_MODES.find((m) => m.value === (style.value === 'full' ? 'datetime' : style.value))?.example }))

const paths = computed(() => sheet.value.fieldSpec.map((f) => f.path))
</script>

<template>
  <div class="sheet-options">
    <template v-if="sheet.schema">
      <h4 class="sheet-options-title">Schema</h4>
      <SchemaIdentity :schema="sheet.schema" />
      <SchemaPicker />
    </template>
    <h4 class="sheet-options-title">Reading the sheet</h4>
    <b-field class="sheet-options-header">
      <b-switch :model-value="!source.noHeader" size="is-small" @update:model-value="source.noHeader = !$event">The sheet has a header row</b-switch>
    </b-field>
    <div class="sheet-options-grid">
      <b-field label="Header row" :message="sheet.headerRow && !source.headerRow ? `Found on row ${sheet.headerRow}` : 'Counted from 1'">
        <OptionalNumber v-model="source.headerRow" :min="1" placeholder="find it" :disabled="source.noHeader" />
      </b-field>
      <b-field label="Header rows" message="More than 1 for merged headers">
        <OptionalNumber v-model="source.headerRows" :min="1" :max="10" placeholder="1" :disabled="source.noHeader" />
      </b-field>
      <b-field label="Data starts on row" :message="`Now row ${sheet.dataStart}`">
        <OptionalNumber v-model="source.dataStart" :min="1" placeholder="after header" />
      </b-field>
      <b-field label="Stop after" message="Rows to read; empty for all">
        <OptionalNumber v-model="source.maxRows" :min="1" placeholder="all rows" />
      </b-field>
    </div>
    <b-field label="Column names">
      <b-select v-model="source.columnNames" size="is-small" expanded>
        <option v-for="option in columnNames" :key="option.value" :value="option.value">{{ option.label }}</option>
      </b-select>
    </b-field>
    <b-field label="Date and time cells" message="For cells the spreadsheet stores as real dates. A column can differ.">
      <b-select v-model="source.datetime" size="is-small" expanded>
        <option v-for="style in dateStyles" :key="style.value" :value="style.value">{{ style.label }} ({{ style.example }})</option>
      </b-select>
    </b-field>
    <b-field>
      <b-switch v-model="source.decimalComma" size="is-small">Numbers use a decimal comma (1.234,5)</b-switch>
    </b-field>

    <fieldset class="sheet-options-output" :disabled="!store.canCustomise">
      <h4 class="sheet-options-title">Output</h4>
      <b-field>
        <b-switch v-model="draft.omitNulls" size="is-small">Leave out empty values, not <code>"key": null</code></b-switch>
      </b-field>
      <b-field>
        <b-switch :model-value="draft.unmapped === 'drop'" size="is-small" @update:model-value="draft.unmapped = $event ? 'drop' : 'keep'">Only output columns I have changed</b-switch>
      </b-field>
      <b-field label="Leave out nested values" message="Output paths to drop after mapping, e.g. size.depth, or addresses.$.postcode for every item of a list.">
        <b-taginput v-model="draft.excludePaths" size="is-small" placeholder="Add a path" ellipsis aria-close-label="Remove path" />
      </b-field>
      <b-field v-if="store.canLink" label="Primary key" message="The output field that identifies a row, or several that do so together (sku and region). Rows added to this dataset later update the row with the same values and are inserted where there is none.">
        <b-taginput v-model="draft.primaryKey" size="is-small" :data="paths" autocomplete open-on-focus allow-new placeholder="Add a field" aria-close-label="Remove field" />
      </b-field>
      <b-field label="Dataset collection" message="Import this worksheet's rows into another collection of yours, by name. Empty keeps the one named after the file and sheet.">
        <b-input v-model="draft.collection" size="is-small" :placeholder="sheet.collection" />
      </b-field>
    </fieldset>
  </div>
</template>
