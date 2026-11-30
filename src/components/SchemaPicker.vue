<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { schemaFits } from '../lib/schemaFit'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * Reads the worksheet with a schema made earlier, in place of mapping it again: one of
 * the account's schemas is chosen and its settings replace the worksheet's own. With
 * several worksheets open, this one's schema can be given to all the others at once.
 */
const store = useWorkspaceStore()
const sheet = computed(() => store.sheet!)

/**
 * The account's other schemas that have been given a name, those this worksheet has the
 * columns for first. One still named after its collection is left out: there is one for
 * every worksheet ever uploaded, most of them with nothing set.
 */
const choices = computed(() =>
  store.schemas
    .filter((s) => s.custom && s.id !== sheet.value.schema?.id && s.version)
    .map((s) => ({ schema: s, fits: schemaFits(s, sheet.value.columns) }))
    .sort((a, b) => Number(b.fits) - Number(a.fits) || a.schema.name.localeCompare(b.schema.name)),
)
const chosen = ref('')
watch(
  () => [sheet.value.datasetId, choices.value.length],
  () => {
    if (!choices.value.some((c) => c.schema.id === chosen.value)) chosen.value = choices.value.find((c) => c.fits)?.schema.id ?? ''
  },
  { immediate: true },
)

const busy = ref(false)
const problem = ref<string | null>(null)
const note = ref<string | null>(null)

async function use() {
  if (!chosen.value || busy.value) return
  busy.value = true
  note.value = null
  problem.value = await store.applySchema(sheet.value, chosen.value)
  busy.value = false
  chosen.value = ''
}

const others = computed(() => store.sheets.length - 1)
async function share() {
  if (busy.value) return
  busy.value = true
  problem.value = null
  note.value = null
  const failed = await store.shareSchema(sheet.value)
  busy.value = false
  const done = others.value - failed.length
  if (failed.length) problem.value = failed.map((f) => `${f.sheet}: ${f.problem}`).join(' · ')
  if (done > 0) note.value = `${done === 1 ? '1 other worksheet now uses' : `${done} other worksheets now use`} this schema. Check each one's tab for columns it lacks.`
}
</script>

<template>
  <div class="schema-picker">
    <b-field v-if="choices.length" label="Use one of your schemas" message="The worksheet is read again with that schema's settings, which replace the ones here. Nothing is imported until you publish.">
      <b-field class="schema-picker-row">
        <b-select v-model="chosen" size="is-small" expanded :disabled="busy || !store.canCustomise" aria-label="Schema">
          <option value="">Choose a schema…</option>
          <option v-for="c in choices" :key="c.schema.id" :value="c.schema.id">
            {{ c.schema.name }}{{ c.fits ? ' — has this sheet’s columns' : '' }} ({{ c.schema.fields.length }} {{ c.schema.fields.length === 1 ? 'field' : 'fields' }})
          </option>
        </b-select>
        <p class="control">
          <b-button size="is-small" type="is-primary" icon-left="file-tree-outline" :disabled="!chosen || !store.canCustomise" :loading="busy" @click="use">Use it</b-button>
        </p>
      </b-field>
    </b-field>
    <b-field v-if="others > 0 && sheet.schema">
      <b-tooltip label="Saves this worksheet's settings, then reads every other worksheet of the file with them. Their own settings are replaced." position="is-right" multilined>
        <b-button size="is-small" icon-left="table-multiple" :disabled="!store.canCustomise" :loading="busy" @click="share">
          Use this schema for the other {{ others === 1 ? 'worksheet' : `${others} worksheets` }}
        </b-button>
      </b-tooltip>
    </b-field>
    <p v-if="note" class="schema-identity-note" role="status">{{ note }}</p>
    <p v-if="problem" class="schema-identity-problem" role="alert">{{ problem }}</p>
  </div>
</template>
