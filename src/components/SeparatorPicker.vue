<script setup lang="ts">
import { computed, ref, watch } from 'vue'

/**
 * A separator chosen by name, since a space or nothing at all cannot be seen in a text
 * box, with "Other…" for one typed by hand.
 */
const props = defineProps<{
  modelValue: string
  options: { value: string; label: string }[]
  label: string
  /** Changes when the picker is shown for something else, so that "Other…" does not carry over. */
  resetKey?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const OTHER = '\u0000other'
const typing = ref(false)
const choice = computed({
  get: () => (!typing.value && props.options.some((o) => o.value === props.modelValue) ? props.modelValue : OTHER),
  set: (value: string) => {
    typing.value = value === OTHER
    if (value !== OTHER) emit('update:modelValue', value)
  },
})
watch(
  () => props.resetKey,
  () => (typing.value = false),
)
</script>

<template>
  <b-field :label="label">
    <b-select v-model="choice" size="is-small">
      <option v-for="o in options" :key="o.value" :value="o.value">{{ o.label }}</option>
      <option :value="OTHER">Other…</option>
    </b-select>
  </b-field>
  <b-field v-if="choice === OTHER" label="Separator">
    <b-input :model-value="modelValue" class="cast-separator" size="is-small" placeholder="::" spellcheck="false" :aria-label="`${label}: separator`" @update:model-value="emit('update:modelValue', String($event))" />
  </b-field>
</template>
