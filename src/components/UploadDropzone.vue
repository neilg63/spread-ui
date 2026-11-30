<script setup lang="ts">
import { computed, ref } from 'vue'
import { useDeleteDataset } from '../lib/deleteDataset'
import { ACCEPT, formatBytes, SHOWN_EXTENSIONS } from '../lib/uploadRules'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * Where a file is dropped or chosen. It is checked (extension, size, first bytes) before
 * anything is sent. Below it, an address can be given for the API to fetch the file from
 * instead, for anyone signed in. A file may be meant for a dataset already there, to add to it or to
 * borrow its settings: a note above the zone says so. Once a file is in, the zone shrinks to a bar naming it, with buttons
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

/** What a link looks like, in the box before one is typed. */
const EXAMPLE_LINKS = 'https://docs.google.com/spreadsheets/d/…  or  https://example.org/data.xlsx'
/** The address typed for the API to fetch the file from. */
const address = ref('')
/** Only an account can have the API fetch for it: a guest uploads the file itself. */
const canFetch = computed(() => !!store.account && store.account.account !== 'guest')

async function fetchAddress() {
  if (store.uploading || !address.value.trim()) return
  if (await store.uploadFromUrl(address.value)) {
    address.value = ''
    replacing.value = false
  }
}

const { ask } = useDeleteDataset()
/** Deletes the dataset of the worksheet on show, on the API; the file's other worksheets stay open. */
function deleteCurrent() {
  const sheet = store.sheet
  if (!sheet) return
  const others = store.sheets.length - 1
  const title = sheet.collection || sheet.sheet || store.upload?.filename || 'this dataset'
  void ask({
    id: sheet.datasetId,
    name: store.sheets.length > 1 && sheet.sheet && sheet.sheet !== title ? `${title} (worksheet ${sheet.sheet})` : title,
    published: !!sheet.published,
    rows: sheet.published?.num_rows ?? 0,
    series: sheet.published?.dataset.series ?? sheet.dataset?.series,
    also: others ? `The file's other ${others === 1 ? 'worksheet stays' : `${others} worksheets stay`} open here.` : undefined,
  })
}

function startAgain() {
  store.reset()
  replacing.value = false
}
</script>

<template>
  <div class="upload-panel">
    <div v-if="store.target" class="upload-target">
      <span class="icon"><i class="mdi" :class="store.target.mode === 'into' ? 'mdi-database-plus-outline' : store.target.mode === 'schema' ? 'mdi-file-tree-outline' : 'mdi-content-copy'" /></span>
      <p v-if="store.target.mode === 'into'">
        The next file is <strong>added to {{ store.target.dataset.name }}</strong> ({{ store.target.dataset.num_rows.toLocaleString() }} rows). It is read with that dataset's settings and
        checked against it; nothing is imported until you publish.
      </p>
      <p v-else-if="store.target.mode === 'schema'">
        The next file starts <strong>a new dataset with the schema {{ store.target.schema.name }}</strong>: its {{ store.target.schema.fields.length }}
        {{ store.target.schema.fields.length === 1 ? 'field' : 'fields' }}, their names and types. The file is checked against it, and you can still change things before publishing.
      </p>
      <p v-else>
        The next file starts <strong>a new dataset with the settings of {{ store.target.dataset.name }}</strong>: its column names, types, groups and filter. You can change them
        before publishing.
      </p>
      <b-button size="is-small" icon-left="close" @click="store.target = null">Cancel</b-button>
    </div>
    <div v-if="store.upload" class="upload-summary">
      <span class="upload-summary-icon icon"><i class="mdi mdi-file-table-outline" /></span>
      <span class="upload-summary-name">{{ store.upload.filename }}</span>
      <span v-if="store.upload.size" class="upload-summary-meta">{{ formatBytes(store.upload.size) }}</span>
      <span v-if="store.sheets.length > 1" class="upload-summary-meta">{{ store.sheets.length }} worksheets</span>
      <span class="upload-summary-actions buttons are-small">
        <b-button icon-left="swap-horizontal" @click="replacing = !replacing">{{ replacing ? 'Keep this file' : 'Replace file' }}</b-button>
        <b-button icon-left="close" @click="startAgain">Start again</b-button>
        <b-tooltip v-if="store.sheet" :label="store.sheet.publishing ? 'It can be deleted once the import has finished' : store.sheets.length > 1 ? 'Delete the dataset of the worksheet on show, on the API, for good' : 'Delete this dataset on the API for good: the upload, its settings and any rows published'" position="is-left" multilined>
          <b-button class="upload-summary-delete" type="is-danger" outlined icon-left="delete-outline" :disabled="store.sheet.publishing" @click="deleteCurrent">{{ store.sheets.length > 1 ? 'Delete this sheet’s dataset' : 'Delete dataset' }}</b-button>
        </b-tooltip>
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

    <form v-if="open" class="upload-url" @submit.prevent="fetchAddress">
      <p class="upload-url-label">Or load a file from a URL</p>
      <b-field class="upload-url-field">
        <b-input
          aria-label="Address of the file to load"
          v-model="address"
          type="url"
          size="is-small"
          icon="link-variant"
          :placeholder="EXAMPLE_LINKS"
          :disabled="!canFetch || store.uploading"
          expanded
        />
        <p class="control">
          <b-button native-type="submit" size="is-small" type="is-primary" icon-left="cloud-download-outline" :loading="store.uploading && !!address" :disabled="!canFetch || store.uploading || !address.trim()">Load</b-button>
        </p>
      </b-field>
      <p class="upload-url-note">
        <template v-if="canFetch">
          A direct link to an .xlsx, .ods or .csv file, or a share link from Google Sheets, Office 365 (OneDrive, SharePoint), Nextcloud or Dropbox.
          <strong>A shared file must be public</strong>: set so that anyone with the link can view it.
        </template>
        <template v-else>Sign in to load a file from a URL. Without an account, upload the file itself.</template>
      </p>
    </form>

    <b-notification v-if="store.uploadError" class="upload-error" type="is-danger" role="alert" aria-close-label="Dismiss" @close="store.uploadError = null">
      {{ store.uploadError }}
    </b-notification>
  </div>
</template>
