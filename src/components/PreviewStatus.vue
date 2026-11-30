<script setup lang="ts">
import { computed } from 'vue'
import { usePreferencesStore } from '../stores/preferences'
import { useWorkspaceStore } from '../stores/workspace'

/** Whether the output on show matches the settings, with the button that fetches it again when it does not. */
const store = useWorkspaceStore()
const prefs = usePreferencesStore()
const sheet = computed(() => store.sheet!)

const status = computed(() => {
  const problems = sheet.value.problems.length
  if (sheet.value.loading) return { text: 'Updating…', icon: 'loading mdi-spin', kind: 'is-loading' }
  if (sheet.value.previewError) return { text: 'Could not update', icon: 'alert-circle-outline', kind: 'is-error' }
  if (problems) return { text: `${problems === 1 ? 'A setting needs' : `${problems} settings need`} attention`, icon: 'alert-circle-outline', kind: 'is-error' }
  if (store.stale) return { text: prefs.autoPreview ? 'Settings changed…' : 'Settings changed', icon: 'pencil-outline', kind: 'is-stale' }
  return { text: 'Up to date', icon: 'check', kind: 'is-fresh' }
})
</script>

<template>
  <span class="json-preview-status" :class="status.kind" role="status">
    <span class="icon is-small"><i class="mdi" :class="`mdi-${status.icon}`" /></span>{{ status.text }}
  </span>
  <b-button v-if="store.stale && !prefs.autoPreview" class="json-preview-refresh" size="is-small" type="is-primary" icon-left="refresh" :loading="sheet.loading" @click="store.refreshPreview(sheet)">
    Update
  </b-button>
</template>
