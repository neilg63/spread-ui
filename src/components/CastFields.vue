<script setup lang="ts">
import { computed, useId } from 'vue'
import InfoLabel from './InfoLabel.vue'
import OptionalNumber from './OptionalNumber.vue'
import { BOOLEAN_MODES, CAST_KINDS, DATE_MODES, LIST_ITEM_FORMATS, type CastDraft } from '../lib/mapping'

/**
 * How cells are read: the kind of value, chosen from a row of small buttons whose
 * tooltips spell each one out, then the options that kind has (decimal places,
 * the words for yes and no, the date style, a list's separator and item type), or a
 * format string of the core library's typed by hand.
 */
const props = defineProps<{
  cast: CastDraft
  compact?: boolean
  /** Leave lists to the form around this one, which has its own controls for splitting cells. */
  withoutList?: boolean
}>()
/** Sets this form's radio buttons apart from another's on the same page. */
const uid = useId()
const kinds = computed(() => (props.withoutList ? CAST_KINDS.filter((k) => k.value !== 'list') : CAST_KINDS))

const booleanHint = computed(() => BOOLEAN_MODES.find((m) => m.value === props.cast.booleanMode)?.hint)
const dateExample = computed(() => DATE_MODES.find((m) => m.value === props.cast.dateMode)?.example)
</script>

<template>
  <div class="cast-fields" :class="{ 'is-compact': compact }">
    <b-field class="cast-kind" :label="compact ? undefined : 'Read as'">
      <div class="cast-kinds" role="radiogroup" aria-label="Read as">
        <b-tooltip v-for="kind in kinds" :key="kind.value" class="cast-kind-choice" :label="kind.note" position="is-top" multilined append-to-body :delay="300">
          <label class="cast-kind-button" :class="{ 'is-chosen': cast.kind === kind.value }">
            <input v-model="cast.kind" class="cast-kind-radio" type="radio" :name="`cast-kind-${uid}`" :value="kind.value" :aria-label="kind.label" />
            <span>{{ kind.short }}</span>
          </label>
        </b-tooltip>
      </div>
    </b-field>

    <b-field v-if="cast.kind === 'integer'" class="cast-option">
      <template #label><InfoLabel text="Decimals are" :info="cast.round ? '1.5 becomes 2, 1.499 becomes 1, -1.5 becomes -2.' : '1.999 becomes 1, -1.999 becomes -1.'" /></template>
      <b-select v-model="cast.round" size="is-small" expanded>
        <option :value="false">Cut off</option>
        <option :value="true">Rounded to the nearest whole number</option>
      </b-select>
    </b-field>

    <b-field v-if="cast.kind === 'number'" class="cast-option">
      <template #label><InfoLabel text="Decimal places" info="Leave empty to keep every digit." /></template>
      <OptionalNumber v-model="cast.precision" :min="1" :max="8" placeholder="all" />
    </b-field>

    <template v-if="cast.kind === 'boolean'">
      <b-field class="cast-option">
        <template #label><InfoLabel text="True and false are" :info="booleanHint" /></template>
        <b-select v-model="cast.booleanMode" size="is-small" expanded>
          <option v-for="mode in BOOLEAN_MODES" :key="mode.value" :value="mode.value">{{ mode.label }}</option>
        </b-select>
      </b-field>
      <b-field v-if="cast.booleanMode === 'custom'" class="cast-option cast-words" grouped>
        <b-field label="Word for true" expanded><b-input v-model="cast.trueWord" size="is-small" placeholder="si" /></b-field>
        <b-field label="Word for false" expanded><b-input v-model="cast.falseWord" size="is-small" placeholder="no" /></b-field>
      </b-field>
    </template>

    <b-field v-if="cast.kind === 'datetime'" class="cast-option">
      <template #label><InfoLabel text="Write as" :info="`For example ${dateExample}`" /></template>
      <b-select v-model="cast.dateMode" size="is-small" expanded>
        <option v-for="mode in DATE_MODES" :key="mode.value" :value="mode.value">{{ mode.label }}</option>
      </b-select>
    </b-field>

    <b-field v-if="cast.kind === 'list'" class="cast-option cast-list" grouped>
      <b-field>
        <template #label><InfoLabel text="Split on" info="The text between items." /></template>
        <b-input v-model="cast.listSeparator" class="cast-separator" size="is-small" placeholder="," />
      </b-field>
      <b-field label="Each item is" expanded>
        <b-select v-model="cast.listOf" size="is-small" expanded>
          <option v-for="item in LIST_ITEM_FORMATS" :key="item.value" :value="item.value">{{ item.label }}</option>
        </b-select>
      </b-field>
    </b-field>

    <b-field v-if="cast.kind === 'custom'" class="cast-option">
      <template #label><InfoLabel text="Format string" info="Any spreadsheet-to-json format: d3, int, float, ds, hm, truthy(si,no), int[](|), text[](;) …" /></template>
      <b-input v-model="cast.raw" size="is-small" placeholder="d3" spellcheck="false" />
    </b-field>
  </div>
</template>
