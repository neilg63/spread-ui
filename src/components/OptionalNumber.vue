<script setup lang="ts">
/** A whole-number box that may be left empty: empty is null, never 0 or an empty string. */
defineProps<{ modelValue: number | null; min?: number; max?: number; placeholder?: string; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()

function update(value: string | number) {
  const number = value === '' || value === null ? Number.NaN : Number(value)
  emit('update:modelValue', Number.isFinite(number) ? Math.floor(number) : null)
}
</script>

<template>
  <b-input
    class="optional-number"
    type="number"
    size="is-small"
    :model-value="modelValue ?? ''"
    :min="min"
    :max="max"
    :placeholder="placeholder"
    :disabled="disabled"
    @update:model-value="update"
  />
</template>
