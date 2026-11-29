<script setup lang="ts">
/**
 * A form control's label with a note behind it: the note is shown as a tooltip on
 * hovering over or focusing the label, which carries a small ℹ to say there is one.
 * Without a note it is the label alone.
 */
defineProps<{
  /** The label's own text; the default slot replaces it. */
  text?: string
  /** The note. Nothing is marked, and no tooltip shown, when it is empty. */
  info?: string | null
}>()
</script>

<template>
  <b-tooltip v-if="info" class="info-label" :label="info" position="is-top" multilined append-to-body :delay="150">
    <span class="info-label-text" tabindex="0" :aria-description="info">
      <slot>{{ text }}</slot>
      <span class="info-mark" aria-hidden="true">ℹ︎</span>
    </span>
  </b-tooltip>
  <span v-else class="info-label-text"><slot>{{ text }}</slot></span>
</template>
