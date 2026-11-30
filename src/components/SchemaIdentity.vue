<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { SchemaInfo } from '../api/types'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * A schema's name and description, to read and to change. A schema starts with the name
 * of the collection it was made for; given one of its own it is listed under Schemas by
 * that name, kept when its datasets go, and can be used for other files with the same
 * columns. Saved to the API on its own, apart from the mapping.
 */
const props = defineProps<{ schema: SchemaInfo }>()
const emit = defineEmits<{ saved: [] }>()
const store = useWorkspaceStore()

const name = ref('')
const description = ref('')
watch(
  () => props.schema,
  (schema) => {
    name.value = schema.name
    description.value = schema.description ?? ''
  },
  { immediate: true },
)
const changed = computed(() => name.value.trim() !== props.schema.name || description.value.trim() !== (props.schema.description ?? ''))
const saving = ref(false)
const problem = ref<string | null>(null)
const done = ref(false)

async function save() {
  if (!changed.value || !name.value.trim() || saving.value) return
  saving.value = true
  problem.value = await store.saveSchema(props.schema.id, name.value.trim(), description.value.trim())
  saving.value = false
  if (problem.value) return
  done.value = true
  setTimeout(() => (done.value = false), 2000)
  emit('saved')
}
</script>

<template>
  <form class="schema-identity" @submit.prevent="save">
    <fieldset :disabled="!store.canCustomise || saving">
      <b-field class="schema-identity-name" label="Schema name" label-position="on-border">
        <b-input v-model="name" size="is-small" maxlength="120" :has-counter="false" required />
      </b-field>
      <b-field class="schema-identity-description" label="Description" label-position="on-border">
        <b-input v-model="description" size="is-small" maxlength="2000" :has-counter="false" placeholder="What a row is, and what the schema is for" />
      </b-field>
      <b-button native-type="submit" size="is-small" type="is-primary" :icon-left="done ? 'check' : 'content-save-outline'" :disabled="!changed || !name.trim()" :loading="saving">{{ done ? 'Saved' : 'Save' }}</b-button>
    </fieldset>
    <p v-if="problem" class="schema-identity-problem" role="alert">{{ problem }}</p>
    <p v-else-if="!store.canCustomise" class="schema-identity-note">Sign in to name schemas and use them again.</p>
    <p v-else-if="!schema.custom" class="schema-identity-note">Named after its collection for now. With a name of its own it is kept under Schemas and can be used for other files with the same columns.</p>
  </form>
</template>
