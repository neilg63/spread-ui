<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { signInLinks } from '../lib/signIn'
import ColumnEditor from '../components/ColumnEditor.vue'
import EndpointPanel from '../components/EndpointPanel.vue'
import FilterBuilder from '../components/FilterBuilder.vue'
import GroupsPanel from '../components/GroupsPanel.vue'
import JsonPreview from '../components/JsonPreview.vue'
import SheetOptions from '../components/SheetOptions.vue'
import SheetTable from '../components/SheetTable.vue'
import UploadDropzone from '../components/UploadDropzone.vue'
import { useWorkspaceStore } from '../stores/workspace'

const store = useWorkspaceStore()
const route = useRoute()
/** Ways for a guest to sign in, where the API offers any. */
const signIn = computed(() => (store.account?.account === 'guest' ? signInLinks(store.account.login, route.fullPath) : []))

/** The settings tab on show: 0 column, 1 groups, 2 sheet, 3 filter. */
const tab = ref(0)

function editColumn(source: string) {
  store.selectedColumn = source
  tab.value = 0
}
</script>

<template>
  <section class="view-page view-convert">
    <p v-if="!store.upload" class="view-subtitle subtitle">Turn a spreadsheet into a JSON API: upload it, shape the output, publish.</p>

    <b-notification v-if="store.accountError" class="convert-account-error" type="is-warning" :closable="false" role="alert">
      {{ store.accountError }} <RouterLink to="/settings">Settings</RouterLink>
    </b-notification>

    <UploadDropzone />

    <ol v-if="!store.upload" class="convert-steps">
      <li><span class="icon"><i class="mdi mdi-table-eye" /></span><strong>Preview</strong> the first rows of each worksheet as a table.</li>
      <li><span class="icon"><i class="mdi mdi-rename-box-outline" /></span><strong>Rename and cast</strong> columns: numbers, yes/no values, dates and times, lists.</li>
      <li><span class="icon"><i class="mdi mdi-code-braces" /></span><strong>Group</strong> related columns into nested objects and lists.</li>
      <li><span class="icon"><i class="mdi mdi-api" /></span><strong>Publish</strong> the rows as an endpoint with filtering, sorting and paging.</li>
    </ol>

    <template v-if="store.sheet">
      <b-notification v-if="!store.canCustomise && signIn.length" class="convert-locked" type="is-info" :closable="false">
        Without an account you can change how the sheet is read, preview it and publish it. To rename, cast and group columns,
        <template v-for="(link, i) in signIn" :key="link.provider">{{ i ? ' or ' : '' }}<a :href="link.href">sign in with {{ link.name }}</a></template>.
        What you have uploaded comes with you.
      </b-notification>
      <b-notification v-else-if="!store.canCustomise" class="convert-locked" type="is-info" :closable="false">
        This API only lets your account ({{ store.account?.allowance.plan }}) change how the sheet is read. Renaming, casting and grouping columns need the
        <code>custom_schema</code> feature on the plan.
      </b-notification>
      <p v-if="store.skipped.length" class="convert-skipped">
        <span class="icon is-small"><i class="mdi mdi-table-off" /></span>
        Left out: <span v-for="(s, i) in store.skipped" :key="i">{{ i ? '; ' : '' }}<strong>{{ s.sheet ?? `sheet ${s.sheet_index + 1}` }}</strong> ({{ s.reason }})</span>.
      </p>

      <div v-if="store.sheets.length > 1" class="convert-sheets tabs is-boxed" role="tablist" aria-label="Worksheets">
        <ul>
          <li v-for="(s, i) in store.sheets" :key="s.datasetId" :class="{ 'is-active': i === store.active }">
            <a role="tab" :aria-selected="i === store.active" @click="store.selectSheet(i)">
              <span class="icon is-small"><i class="mdi" :class="s.published ? 'mdi-api' : 'mdi-table'" /></span>
              <span>{{ s.sheet ?? `Sheet ${s.sheetIndex + 1}` }}</span>
            </a>
          </li>
        </ul>
      </div>

      <p v-if="store.sheet.reusedMapping" class="convert-reused">
        <span class="icon is-small"><i class="mdi mdi-history" /></span>
        This sheet was uploaded before: the mapping saved then has been applied.
      </p>

      <SheetTable :key="store.sheet.datasetId" @edit="editColumn" @grouped="tab = 1" />

      <div class="convert-workbench columns is-variable is-4">
        <div class="convert-settings column is-5-desktop">
          <b-tabs v-model="tab" class="convert-settings-tabs" size="is-small" type="is-boxed" :animated="false">
            <b-tab-item label="Column" icon="table-column">
              <ColumnEditor @groups="tab = 1" />
            </b-tab-item>
            <b-tab-item icon="code-braces" :label="store.sheet.draft.groups.length ? `Groups (${store.sheet.draft.groups.length})` : 'Groups'" :disabled="!store.canCustomise">
              <GroupsPanel />
            </b-tab-item>
            <b-tab-item label="Sheet" icon="table-cog">
              <SheetOptions />
            </b-tab-item>
            <b-tab-item icon="filter-outline" label="Filter" :disabled="!store.canCustomise">
              <FilterBuilder />
            </b-tab-item>
          </b-tabs>
        </div>
        <div class="convert-output column is-7-desktop">
          <JsonPreview />
          <EndpointPanel />
        </div>
      </div>
    </template>
  </section>
</template>
