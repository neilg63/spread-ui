<script setup lang="ts">
import { computed } from 'vue'
import PatternRule from './PatternRule.vue'
import type { PatternSuggestion } from '../api/types'
import { addGroup, GROUP_KINDS, newCast, pathProblem, removeGroup, setGroup, setGroupKind, type GroupDraft, type GroupKind } from '../lib/mapping'
import { matchColumns, parseSource } from '../lib/patterns'
import { useWorkspaceStore } from '../stores/workspace'

/**
 * Groups: sets of related columns combined into one nested value, an object, a list of
 * values or a list of objects. Below them, pattern rules do the same for every column
 * with part of its name in common (the start, the end or both), including columns a
 * later file adds.
 */
const store = useWorkspaceStore()
const draft = computed(() => store.sheet!.draft)

const columnNames = computed(() => store.sheet!.columns.map((c) => c.key))

/** Patterns found in the column names that no rule takes yet. */
const found = computed(() => {
  const taken = draft.value.patterns.map((p) => {
    const parts = parseSource(p.source)
    return parts ? matchColumns(parts, columnNames.value).map((m) => m.column).join('\n') : ''
  })
  return (store.sheet!.patternSuggestions ?? []).filter((s) => !taken.includes(s.columns.join('\n')))
})

function members(group: GroupDraft) {
  return draft.value.columns.filter((c) => c.groupId === group.id)
}

const loose = computed(() => draft.value.columns.filter((c) => !c.groupId && !c.exclude))

/** One line of JSON showing the shape a group produces, with the columns' names in place of values. */
function shape(group: GroupDraft): string {
  const cols = members(group)
  const key = JSON.stringify(group.path.split('.').pop() || 'group')
  if (!cols.length) return `${key}: …`
  if (group.kind === 'object') return `${key}: { ${cols.map((c) => `"${c.leaf.trim() || c.source}": ‹${c.source}›`).join(', ')} }`
  if (group.kind === 'list') return `${key}: [${cols.map((c) => `‹${c.source}›`).join(', ')}]`
  const items = new Map<string, string[]>()
  for (const c of cols) {
    const id = c.itemId.trim() || c.source
    items.set(id, [...(items.get(id) ?? []), `"${c.leaf.trim() || 'value'}": ‹${c.source}›`])
  }
  const label = (id: string) => (/^-?\d+$/.test(id) ? id : `"${id}"`)
  return `${key}: [${[...items].map(([id, fields]) => `{ "${group.keyField.trim() || 'key'}": ${label(id)}, ${fields.join(', ')} }`).join(', ')}]`
}

function add(group: GroupDraft, source: string) {
  if (source) setGroup(draft.value, source, group.id)
}

function edit(source: string) {
  store.selectedColumn = source
}

function addPattern(from?: PatternSuggestion) {
  draft.value.patterns.push({ source: from?.source ?? '', target: from?.target ?? '', cast: newCast(), exclude: false })
}
</script>

<template>
  <div class="groups-panel">
    <p v-if="!draft.groups.length" class="groups-empty">
      Combine related columns into one nested value. Tick their headings in the table and choose a shape, or start an empty group here.
    </p>

    <article v-for="(group, g) in draft.groups" :key="group.id" class="group-card" :class="`is-group-${g % 6}`">
      <header class="group-card-header">
        <b-field class="group-path" label="Group name" :type="pathProblem(group.path, false) ? 'is-danger' : undefined" :message="pathProblem(group.path, false) ?? undefined">
          <b-input v-model="group.path" size="is-small" spellcheck="false" placeholder="sales" />
        </b-field>
        <b-field class="group-kind" label="Shape">
          <b-select :model-value="group.kind" size="is-small" @update:model-value="setGroupKind(draft, group, $event as GroupKind)">
            <option v-for="kind in GROUP_KINDS" :key="kind.value" :value="kind.value">{{ kind.label }}</option>
          </b-select>
        </b-field>
        <b-field v-if="group.kind === 'records'" class="group-key-field" label="Label field">
          <b-input v-model="group.keyField" size="is-small" spellcheck="false" placeholder="year" />
        </b-field>
        <b-tooltip class="group-remove" label="Remove the group; its columns stay" position="is-left">
          <b-button size="is-small" icon-left="delete-outline" aria-label="Remove group" @click="removeGroup(draft, group.id)" />
        </b-tooltip>
      </header>
      <p class="group-blurb">{{ GROUP_KINDS.find((k) => k.value === group.kind)?.blurb }}</p>

      <table v-if="members(group).length" class="group-members table is-narrow is-fullwidth">
        <thead>
          <tr>
            <th scope="col">Column</th>
            <th v-if="group.kind === 'object'" scope="col">Key in the object</th>
            <th v-if="group.kind === 'records'" scope="col">{{ group.keyField.trim() || 'key' }}</th>
            <th v-if="group.kind === 'records'" scope="col">Value goes in</th>
            <th scope="col"><span class="is-sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="column in members(group)" :key="column.source">
            <td><a class="group-member-name" role="button" title="Edit this column" @click="edit(column.source)">{{ column.source }}</a></td>
            <td v-if="group.kind === 'object'"><b-input v-model="column.leaf" size="is-small" :placeholder="column.source" spellcheck="false" :aria-label="`Key for ${column.source}`" /></td>
            <td v-if="group.kind === 'records'"><b-input v-model="column.itemId" size="is-small" :placeholder="column.source" spellcheck="false" :aria-label="`Label for ${column.source}`" /></td>
            <td v-if="group.kind === 'records'"><b-input v-model="column.leaf" size="is-small" placeholder="value" spellcheck="false" :aria-label="`Value field for ${column.source}`" /></td>
            <td class="group-member-actions"><b-button size="is-small" icon-left="close" :aria-label="`Take ${column.source} out of the group`" @click="setGroup(draft, column.source, '')" /></td>
          </tr>
        </tbody>
      </table>

      <b-field class="group-add-column">
        <b-select size="is-small" :model-value="''" :disabled="!loose.length" aria-label="Add a column to this group" @update:model-value="add(group, $event as string)">
          <option value="">{{ loose.length ? 'Add a column…' : 'Every column is placed' }}</option>
          <option v-for="column in loose" :key="column.source" :value="column.source">{{ column.source }}</option>
        </b-select>
      </b-field>
      <pre class="group-shape" aria-label="Resulting shape">{{ shape(group) }}</pre>
    </article>

    <div class="groups-new buttons are-small">
      <span class="groups-new-label">New group:</span>
      <b-tooltip v-for="kind in GROUP_KINDS" :key="kind.value" :label="kind.example" position="is-top">
        <b-button :icon-left="kind.icon" @click="addGroup(draft, kind.value, [])">{{ kind.label }}</b-button>
      </b-tooltip>
    </div>

    <section class="pattern-rules">
      <h4 class="pattern-rules-title">Pattern rules</h4>
      <p class="pattern-rules-blurb">
        A rule places, or leaves out, every column that shares part of its name, so next month's file can add <code>sales_2026</code> without a change here. Pick
        one found in this sheet, or type the shared part with a placeholder where the names differ: <code>{name}</code> for text,
        <code>[n]</code> for a number, <code>*</code> for a part to ignore.
      </p>
      <PatternRule
        v-for="(pattern, i) in draft.patterns"
        :key="i"
        :pattern="pattern"
        :columns="columnNames"
        :suggestions="store.sheet!.patternSuggestions ?? []"
        @remove="draft.patterns.splice(i, 1)"
      />
      <div class="pattern-add">
        <template v-if="found.length">
          <span class="pattern-found-label">Found in this sheet:</span>
          <b-tooltip v-for="suggestion in found" :key="suggestion.source" :label="suggestion.columns.join(', ')" position="is-top" multilined>
            <b-button class="pattern-found" size="is-small" @click="addPattern(suggestion)">
              <code>{{ suggestion.source }}</code>
              <span class="pattern-found-count">{{ suggestion.columns.length }}</span>
            </b-button>
          </b-tooltip>
        </template>
        <b-button size="is-small" icon-left="plus" @click="addPattern()">{{ found.length ? 'Another rule' : 'Add a rule' }}</b-button>
      </div>
    </section>
  </div>
</template>
