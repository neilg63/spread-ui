<script setup lang="ts">
import { computed, ref } from 'vue'
import { ACCEPT, formatBytes, SHOWN_EXTENSIONS } from '../lib/uploadRules'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * Where a file is dropped or chosen. It is checked (extension, size, first bytes) before
 * anything is sent. Once a file is in, the zone shrinks to a bar naming it, with buttons
 * to replace it or start again.
 */
const store = useWorkspaceStore()

const hovered = ref(false)
/** Whether the full zone is shown although a file is already in, to replace it. */
const replacing = ref(false)
const input = ref<HTMLInputElement | null>(null)

const open = computed(() => !store.upload || replacing.value)
const limit = computed(() => formatBytes(store.maxUploadBytes))
const formats = SHOWN_EXTENSIONS.map((ext) => `.${ext}`).join('  ')

async function take(files: FileList | null | undefined) {
  hovered.value = false
  if (store.uploading || !files?.length) return
  if (files.length > 1) {
    store.uploadError = 'Drop one file at a time.'
    return
  }
  if (await store.uploadFile(files[0]!)) replacing.value = false
  // Cleared, so that choosing the same file again is still a change.
  if (input.value) input.value.value = ''
}

function startAgain() {
  store.reset()
  replacing.value = false
}
</script>

<template>
  <div class="upload-panel">
    <div v-if="store.upload" class="upload-summary">
      <span class="upload-summary-icon icon"><i class="mdi mdi-file-table-outline" /></span>
      <span class="upload-summary-name">{{ store.upload.filename }}</span>
      <span class="upload-summary-meta">{{ formatBytes(store.upload.size) }}</span>
      <span v-if="store.sheets.length > 1" class="upload-summary-meta">{{ store.sheets.length }} worksheets</span>
      <span class="upload-summary-actions buttons are-small">
        <b-button icon-left="swap-horizontal" @click="replacing = !replacing">{{ replacing ? 'Keep this file' : 'Replace file' }}</b-button>
        <b-button icon-left="close" @click="startAgain">Start again</b-button>
      </span>
    </div>

    <label
      v-if="open"
      class="upload-dropzone"
      :class="{ 'is-hovered': hovered, 'is-busy': store.uploading, 'is-compact': !!store.upload }"
      @dragenter.prevent="hovered = true"
      @dragover.prevent="hovered = true"
      @dragleave.prevent="hovered = false"
      @drop.prevent="take($event.dataTransfer?.files)"
    >
      <input ref="input" class="upload-dropzone-input" type="file" :accept="ACCEPT" :disabled="store.uploading" @change="take(($event.target as HTMLInputElement).files)" />
      <span class="upload-dropzone-icon icon is-large"><i class="mdi mdi-48px" :class="store.uploading ? 'mdi-cloud-upload-outline' : 'mdi-tray-arrow-up'" /></span>
      <span class="upload-dropzone-title">{{ store.uploading ? 'Uploading…' : hovered ? 'Drop it here' : 'Drop a spreadsheet here, or click to choose one' }}</span>
      <span class="upload-dropzone-formats">{{ formats }}</span>
      <span class="upload-dropzone-limit">Up to {{ limit }}. Each worksheet becomes its own JSON endpoint.</span>
      <b-progress v-if="store.uploading" class="upload-dropzone-progress" type="is-primary" size="is-small" :value="store.uploadProgress < 1 ? store.uploadProgress * 100 : undefined" :max="100" />
    </label>

    <b-notification v-if="store.uploadError" class="upload-error" type="is-danger" role="alert" aria-close-label="Dismiss" @close="store.uploadError = null">
      {{ store.uploadError }}
    </b-notification>
  </div>
</template>
