<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { DEFAULT_API_BASE, usePreferencesStore } from '../stores/preferences'
import { useWorkspaceStore } from '../stores/workspace'
import { formatBytes } from '../lib/uploadRules'

const prefs = usePreferencesStore()
const { theme, autoPreview, jsonDepth, previewRows } = storeToRefs(prefs)
const workspace = useWorkspaceStore()

/** The sizes on offer, with the one in use among them even if the API no longer lists it. */
const sizes = computed(() => [...new Set([...workspace.previewSizes, previewRows.value])].sort((a, b) => a - b))

// Typed here and applied on leaving the box: a new address drops the file being worked on.
const apiBase = ref(prefs.apiBase)
watch(
  () => prefs.apiBase,
  (value) => (apiBase.value = value),
)
function applyApiBase() {
  const typed = apiBase.value.trim().replace(/\/+$/, '')
  // The build's own address is stored as no override, so that a new build can change it.
  prefs.apiBase = typed === DEFAULT_API_BASE ? '' : typed
}
</script>

<template>
  <section class="view-page view-settings">
    <p class="view-subtitle subtitle">Preferences are saved to this browser's local storage.</p>

    <div class="settings-form view-form box">
      <b-field horizontal label="API base URL" :message="`Where spreadsheet-api listens. Leave empty for this site's own, ${DEFAULT_API_BASE}. Changing it clears the file being worked on, which belongs to the API it was uploaded to.`">
        <b-input v-model="apiBase" :placeholder="DEFAULT_API_BASE" size="is-small" @blur="applyApiBase" @keyup.enter="applyApiBase" />
      </b-field>
      <b-field horizontal label="Colour scheme">
        <b-select v-model="theme" size="is-small">
          <option value="system">Follow the system</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </b-select>
      </b-field>
      <b-field horizontal label="Rows to preview" message="How many rows of a worksheet are read for the table and the JSON preview. More rows give a better idea of sparse columns and take a little longer. Also in the bar above the table.">
        <b-select v-model="previewRows" size="is-small">
          <option v-for="n in sizes" :key="n" :value="n">{{ n }} rows</option>
        </b-select>
      </b-field>
      <b-field horizontal label="JSON preview" message="Off: a changed mapping is flagged and waits for the Update button. On: the preview is fetched again a moment after the last change.">
        <b-switch v-model="autoPreview" size="is-small">Update automatically as settings change</b-switch>
      </b-field>
      <b-field horizontal label="Expand JSON to" message="How many levels of the preview start out open.">
        <b-select v-model="jsonDepth" size="is-small">
          <option v-for="n in 6" :key="n" :value="n">{{ n }} {{ n === 1 ? 'level' : 'levels' }}</option>
        </b-select>
      </b-field>
      <div class="settings-actions buttons mt-2">
        <b-button type="is-danger" outlined size="is-small" @click="prefs.resetToDefaults()">Reset preferences</b-button>
      </div>
    </div>

    <div class="settings-account box">
      <h2 class="settings-account-title">This API and your account</h2>
      <b-notification v-if="workspace.accountError" type="is-danger" :closable="false" role="alert">{{ workspace.accountError }}</b-notification>
      <dl v-else-if="workspace.account" class="settings-account-list">
        <dt>Account</dt>
        <dd>{{ workspace.account.account }} · {{ workspace.account.allowance.plan }} plan</dd>
        <dt>Upload limit</dt>
        <dd>{{ formatBytes(workspace.maxUploadBytes) }} here (the API allows {{ formatBytes(workspace.account.max_upload_bytes) }})</dd>
        <dt>Rows per import</dt>
        <dd>{{ workspace.account.allowance.max_rows.toLocaleString() }}</dd>
        <dt>Imports left this hour</dt>
        <dd>{{ workspace.account.allowance.imports_left_hour.toLocaleString() }}</dd>
        <dt>Features</dt>
        <dd>
          <span v-for="feature in workspace.account.allowance.features" :key="feature" class="tag settings-feature">{{ feature }}</span>
        </dd>
      </dl>
      <div class="buttons mt-2">
        <b-button size="is-small" icon-left="refresh" @click="workspace.loadAccount()">Check again</b-button>
      </div>
    </div>
  </section>
</template>
