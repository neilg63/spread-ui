<script setup lang="ts">
import { computed } from 'vue'
import { FILTER_OPS, newFilterRule, type FilterRuleDraft, type ValueShape } from '../lib/mapping'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * Which rows are imported at all. A list of conditions on output fields, all or any of
 * which must hold; or the same thing typed as text or as a rule tree.
 */
const store = useWorkspaceStore()
const sheet = computed(() => store.sheet!)
const filter = computed(() => sheet.value.draft.filter)
const fields = computed(() => sheet.value.fieldSpec.map((f) => f.path))
const problems = computed(() => sheet.value.problems.filter((p) => p.path.startsWith('filter')))

function shapeOf(rule: FilterRuleDraft): ValueShape {
  return FILTER_OPS.find((op) => op.value === rule.op)?.shape ?? 'one'
}

function labelOf(value: string): string {
  return store.options?.filter_ops.find((op) => op.value === value)?.label ?? FILTER_OPS.find((op) => op.value === value)?.label ?? value
}
</script>

<template>
  <fieldset class="filter-builder" :disabled="!store.canCustomise">
    <p class="filter-blurb">Only rows that match are imported. Conditions test the output fields, after mapping.</p>
    <b-field class="filter-mode">
      <b-radio-button v-model="filter.mode" native-value="rules" size="is-small">Conditions</b-radio-button>
      <b-radio-button v-model="filter.mode" native-value="text" size="is-small">As text</b-radio-button>
      <b-radio-button v-model="filter.mode" native-value="json" size="is-small">Rule tree</b-radio-button>
    </b-field>

    <b-notification v-for="(p, i) in problems" :key="i" class="filter-problem" type="is-danger" :closable="false" role="alert">{{ p.message }}</b-notification>

    <template v-if="filter.mode === 'rules'">
      <b-field v-if="filter.rules.length > 1" class="filter-combine" label="Import a row when">
        <b-select v-model="filter.combine" size="is-small">
          <option value="all">every condition holds</option>
          <option value="any">any condition holds</option>
        </b-select>
      </b-field>
      <div v-for="(rule, i) in filter.rules" :key="i" class="filter-rule">
        <b-select v-model="rule.field" class="filter-rule-field" size="is-small" aria-label="Field">
          <option value="">Field…</option>
          <option v-if="rule.field && !fields.includes(rule.field)" :value="rule.field">{{ rule.field }}</option>
          <option v-for="field in fields" :key="field" :value="field">{{ field }}</option>
        </b-select>
        <b-select v-model="rule.op" class="filter-rule-op" size="is-small" aria-label="Comparison">
          <option v-for="op in FILTER_OPS" :key="op.value" :value="op.value">{{ labelOf(op.value) }}</option>
        </b-select>
        <b-input v-if="shapeOf(rule) !== 'none'" v-model="rule.value" class="filter-rule-value" size="is-small" :placeholder="shapeOf(rule) === 'list' ? 'a, b, c' : shapeOf(rule) === 'pair' ? 'from' : 'value'" aria-label="Value" />
        <b-input v-if="shapeOf(rule) === 'pair'" v-model="rule.value2" class="filter-rule-value" size="is-small" placeholder="to" aria-label="Upper value" />
        <b-tooltip label="Match upper and lower case exactly" position="is-left">
          <b-checkbox v-model="rule.caseSensitive" class="filter-rule-case" size="is-small">Aa</b-checkbox>
        </b-tooltip>
        <b-button class="filter-rule-remove" size="is-small" icon-left="close" aria-label="Remove condition" @click="filter.rules.splice(i, 1)" />
      </div>
      <b-button class="filter-add" size="is-small" icon-left="plus" @click="filter.rules.push(newFilterRule())">Add a condition</b-button>
    </template>

    <b-field v-else-if="filter.mode === 'text'" label="Filter" message="spread-cli syntax, for example: age >= 18 and name ILIKE 'a%'">
      <b-input v-model="filter.text" type="textarea" size="is-small" rows="3" spellcheck="false" />
    </b-field>

    <b-field v-else label="Rule tree (JSON)" message='Nest "all", "any" and "not", for example: {"all": [{"field": "price", "op": "gte", "value": 10}, {"any": [...]}]}'>
      <b-input v-model="filter.json" type="textarea" size="is-small" rows="6" spellcheck="false" />
    </b-field>
  </fieldset>
</template>
