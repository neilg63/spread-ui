<script setup lang="ts">
import { computed, ref } from 'vue'
import CastFields from './CastFields.vue'
import type { PatternSuggestion } from '../api/types'
import type { PatternDraft } from '../lib/mapping'
import { followRename, matchColumns, parseSource, targetChoices, targetShape, type TargetChoice } from '../lib/patterns'

/**
 * One pattern rule: the columns it takes, picked from the patterns found in the sheet or
 * typed, and where they go, picked from the shapes that suit them or typed. Below, the
 * columns the rule matches, with the part that differs marked, and the JSON they become.
 */
const props = defineProps<{
  pattern: PatternDraft
  /** The sheet's column names, in order. */
  columns: string[]
  suggestions: PatternSuggestion[]
}>()
defineEmits<{ remove: [] }>()

type TargetOption = TargetChoice & { exclude?: boolean }
const LEAVE_OUT: TargetOption = { target: '', label: 'Leave these columns out of the output', exclude: true }

/** The most matched columns listed before the rest are counted. */
const MATCHES_SHOWN = 8

const parts = computed(() => parseSource(props.pattern.source))
const matches = computed(() => (parts.value ? matchColumns(parts.value, props.columns) : []))
/** The shapes that suit the pattern, then the way to drop its columns. */
const choices = computed<TargetOption[]>(() => (parts.value ? [...targetChoices(parts.value), LEAVE_OUT] : []))

/** The last source that was a pattern, to tell what a later edit changed. */
const lastPattern = ref(parts.value ? props.pattern.source : '')

function sameColumns(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((column, i) => column === b[i])
}

/** A suggestion with its placeholder under the name already typed here, so that picking it keeps `{region}`. */
function inTypedTerms(suggestion: PatternSuggestion, typed: string): PatternSuggestion {
  const name = /[{[]([a-z0-9_]+)[}\]]/.exec(typed)?.[1]
  if (!name || name === suggestion.capture) return suggestion
  const rename = (text: string) => text.split(`{${suggestion.capture}}`).join(`{${name}}`).split(`[${suggestion.capture}]`).join(`[${name}]`)
  return { ...suggestion, source: rename(suggestion.source), target: rename(suggestion.target), capture: name }
}

/** Patterns found in the sheet that fit what has been typed, other than the one already here. */
const sourceOptions = computed(() => {
  const typed = props.pattern.source.trim().toLowerCase()
  const fragments = typed.split(/\{[^}]*\}?|\[[^\]]*\]?|\*/).filter(Boolean)
  const matched = matches.value.map((m) => m.column)
  return props.suggestions
    .filter((s) => {
      if (matched.length && sameColumns(s.columns, matched)) return false
      return fragments.every((f) => s.source.includes(f) || s.columns.some((c) => c.includes(f)))
    })
    .map((s) => inTypedTerms(s, typed))
})

/** Keeps the target in step with the source: a first target, the same shape for new columns, a renamed placeholder. */
function setSource(value: string | number) {
  const source = String(value)
  if (source === props.pattern.source) return
  props.pattern.source = source
  const now = parseSource(source)
  if (!now) return
  if (props.pattern.exclude) {
    lastPattern.value = source
    return
  }
  const before = parseSource(lastPattern.value)
  const shape = before ? targetChoices(before).findIndex((c) => c.target === props.pattern.target) : -1
  const fresh = targetChoices(now)
  if (!props.pattern.target.trim()) props.pattern.target = fresh[0].target
  else if (shape >= 0 && shape < fresh.length) props.pattern.target = fresh[shape].target
  else props.pattern.target = followRename(lastPattern.value, source, props.pattern.target)
  lastPattern.value = source
}

function pickSource(option: PatternSuggestion | null) {
  if (!option) return
  props.pattern.source = option.source
  props.pattern.target = option.target
  lastPattern.value = option.source
}

function pickTarget(option: TargetOption | null) {
  if (!option) return
  props.pattern.target = option.target
  props.pattern.exclude = !!option.exclude
}

/** Back from leaving the columns out to placing them, in the first shape that suits. */
function place() {
  props.pattern.exclude = false
  if (!props.pattern.target.trim() && parts.value) props.pattern.target = targetChoices(parts.value)[0].target
}

const sourceProblem = computed(() => {
  if (!props.pattern.source.trim()) return null
  if (!parts.value) return 'Put a placeholder where the names differ: sales_{region}, {product}_price, file_[n].'
  return matches.value.length ? null : 'No column in this sheet fits.'
})

const outcome = computed(() => (matches.value.length && !props.pattern.exclude ? targetShape(props.pattern.target, matches.value) : null))
const targetProblem = computed(() => (outcome.value && 'problem' in outcome.value ? outcome.value.problem : null))
const shape = computed(() => (outcome.value && 'shape' in outcome.value ? outcome.value.shape : null))
</script>

<template>
  <div class="pattern-rule">
    <b-field class="pattern-source" label="Columns named" :type="sourceProblem ? 'is-danger' : undefined" :message="sourceProblem ?? undefined">
      <b-autocomplete
        :model-value="pattern.source"
        :data="sourceOptions"
        :custom-formatter="(option: PatternSuggestion) => option.source"
        size="is-small"
        open-on-focus
        placeholder="sales_{region}"
        spellcheck="false"
        aria-label="Columns named"
        @update:model-value="setSource"
        @select="pickSource"
      >
        <template #default="{ option }">
          <code class="pattern-option-code">{{ option.source }}</code>
          <span class="pattern-option-note">{{ option.columns.length }} columns: {{ option.values.join(', ') }}</span>
        </template>
      </b-autocomplete>
    </b-field>
    <span class="pattern-arrow icon" aria-hidden="true"><i class="mdi mdi-arrow-right" /></span>
    <b-field v-if="pattern.exclude" class="pattern-target pattern-left-out" label="Go to">
      <span class="pattern-left-out-note"><span class="icon is-small"><i class="mdi mdi-eye-off-outline" /></span> Left out of the output</span>
      <b-button size="is-small" @click="place">Place them</b-button>
    </b-field>
    <b-field v-else class="pattern-target" label="Go to" :type="targetProblem ? 'is-danger' : undefined" :message="targetProblem ?? undefined">
      <b-autocomplete
        v-model="pattern.target"
        :data="choices"
        :custom-formatter="(option: TargetOption) => option.target"
        size="is-small"
        open-on-focus
        placeholder="sales.{region}"
        spellcheck="false"
        aria-label="Go to"
        @select="pickTarget"
      >
        <template #default="{ option }">
          <code v-if="option.target" class="pattern-option-code">{{ option.target }}</code>
          <span :class="option.target ? 'pattern-option-note' : 'pattern-option-plain'">{{ option.label }}</span>
        </template>
      </b-autocomplete>
    </b-field>
    <b-button class="pattern-remove" size="is-small" icon-left="close" aria-label="Remove rule" @click="$emit('remove')" />

    <p v-if="matches.length" class="pattern-matches" :class="{ 'is-left-out': pattern.exclude }">
      <span class="pattern-matches-count">{{ matches.length === 1 ? '1 column' : `${matches.length} columns` }}</span>
      <span v-for="match in matches.slice(0, MATCHES_SHOWN)" :key="match.column" class="pattern-match">
        <template v-for="(piece, p) in match.pieces" :key="p"><mark v-if="piece.capture">{{ piece.text }}</mark><template v-else>{{ piece.text }}</template></template>
      </span>
      <span v-if="matches.length > MATCHES_SHOWN" class="pattern-matches-more">and {{ matches.length - MATCHES_SHOWN }} more</span>
    </p>
    <CastFields v-if="!pattern.exclude" class="pattern-cast" :cast="pattern.cast" compact />
    <pre v-if="shape" class="group-shape pattern-shape" aria-label="Resulting shape">{{ shape }}</pre>
  </div>
</template>
