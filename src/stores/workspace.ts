import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { ApiFailure, createApi, isCancelled, toFailure } from '../api/client'
import type { AccountInfo, ColumnInfo, Compatibility, DatasetSummary, DeleteResponse, FieldSpec, ImportMode, ImportResponse, MappingDoc, MappingOptions, PatternSuggestion, Row, SchemaInfo, SchemaSummary, SheetOverview, SkippedSheet, UploadInfo, UploadResponse } from '../api/types'
import { compileDraft, draftFromMapping, newJoin, newParts, syncColumns, type Compiled, type SheetDraft } from '../lib/mapping'
import { checkFile, DEFAULT_MAX_BYTES } from '../lib/uploadRules'
import { usePreferencesStore } from './preferences'

const STORAGE_KEY = 'spread-ui.workspace.v1'

/** How long the settings must be left alone before the preview is fetched again. */
const PREVIEW_DELAY_MS = 400

/** A problem with a sheet's mapping, tied to a column where it can be. */
export interface SheetProblem {
  /** Where in the mapping document, e.g. `fields[2].format` or `source.header_row`. */
  path: string
  message: string
  /** The natural key of the column at fault, when the problem is one column's. */
  column?: string
}

/** One worksheet of the uploaded file: its columns, the mapping being edited, and the latest preview. */
export interface SheetState {
  datasetId: string
  /** The worksheet's name; null for a delimited text file, which has one unnamed sheet. */
  sheet: string | null
  sheetIndex: number
  collection: string
  /** The collection's id: the address that follows its rows through later imports. Absent in a workspace saved before it was kept. */
  collectionId?: string
  /** The schema its settings are a version of. Absent in a workspace saved before schemas had names. */
  schema?: SchemaInfo
  /** Whether the mapping came from an earlier upload of the same file and sheet. */
  reusedMapping: boolean
  /** How the sheet compares with the dataset it adds to or borrowed its settings from, if it has one. */
  compatibility?: Compatibility
  columns: ColumnInfo[]
  /** Pattern rules the column names suggest. Absent from a workspace saved before they existed. */
  patternSuggestions?: PatternSuggestion[]
  /** The first rows as read, before any column is mapped: what the table shows. */
  sourceRows: Row[]
  rowCount: number
  headerRow: number | null
  dataStart: number
  draft: SheetDraft
  /** The first rows after mapping: what the JSON preview shows. */
  rows: Row[]
  fieldSpec: FieldSpec[]
  /** JSON Schema of one output row. */
  definition: Record<string, unknown> | null
  problems: SheetProblem[]
  /** A failure that is not about the mapping: the API unreachable, the upload expired. */
  previewError: string | null
  loading: boolean
  /** The `source` options and preview size the columns and source rows were read with. */
  sourceJson: string
  /** The mapping document and preview size the preview on show was made from; empty before the first. */
  previewJson: string
  dataset: DatasetSummary | null
  publishing: boolean
  publishError: string | null
  /** The result of the last import, once the sheet has been published. */
  published: ImportResponse | null
  /** The mapping document that was published, as JSON, to tell when it has changed since. */
  publishedJson: string
}

interface Persisted {
  apiBase: string
  upload: UploadInfo | null
  skipped: SkippedSheet[]
  sheets: SheetState[]
  active: number
}

function loadFromStorage(apiBase: string): Persisted | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') as Persisted | null
    // Datasets belong to the API they were uploaded to.
    if (!(saved && saved.apiBase === apiBase && Array.isArray(saved.sheets) && saved.upload)) return null
    // A draft kept by an earlier version has no join or parts settings yet.
    for (const sheet of saved.sheets) {
      for (const column of sheet.draft?.columns ?? []) {
        column.join ??= newJoin()
        column.parts ??= newParts()
      }
    }
    return saved
  } catch {
    return null
  }
}

function hasCustomisation(doc: MappingDoc): boolean {
  return Object.keys(doc).some((key) => key !== 'source' && key !== 'unmapped' && key !== 'omit_nulls') || doc.unmapped === 'drop' || !!doc.omit_nulls
}

/** The sizes offered when the API does not list its own. */
export const PREVIEW_SIZES = [10, 30, 50, 100, 250, 500, 1000]

/** A mapping document and the preview size it was asked for with: what a preview depends on. */
function previewKey(doc: MappingDoc, rows: number): string {
  return `${rows}:${JSON.stringify(doc)}`
}

function sheetFromOverview(overview: SheetOverview, rows: number): SheetState {
  const sourceJson = previewKey({ source: overview.mapping.source ?? {} }, rows)
  return {
    datasetId: overview.dataset_id,
    sheet: overview.sheet,
    sheetIndex: overview.sheet_index,
    collection: overview.collection?.name ?? '',
    collectionId: overview.collection?.id,
    schema: overview.schema,
    reusedMapping: !overview.compatibility && (!!overview.collection?.reused_mapping || hasCustomisation(overview.mapping)),
    compatibility: overview.compatibility,
    columns: overview.columns,
    patternSuggestions: overview.pattern_suggestions ?? [],
    sourceRows: overview.rows,
    rowCount: overview.row_count,
    headerRow: overview.header_row,
    dataStart: overview.data_start,
    draft: draftFromMapping(overview.mapping, overview.columns),
    rows: overview.rows,
    fieldSpec: overview.field_spec,
    definition: null,
    problems: overview.mapping_errors.map((e) => ({ ...e })),
    previewError: null,
    loading: false,
    // With a reused mapping the rows above are already mapped: an empty value has the unmapped ones fetched.
    sourceJson: hasCustomisation(overview.mapping) ? '' : sourceJson,
    previewJson: '',
    dataset: null,
    publishing: false,
    publishError: null,
    published: null,
    publishedJson: '',
  }
}

export const useWorkspaceStore = defineStore('workspace', () => {
  const prefs = usePreferencesStore()
  const api = computed(() => createApi(prefs.api))

  // ---- The account and the API's option lists ----

  const account = ref<AccountInfo | null>(null)
  const accountError = ref<string | null>(null)
  const options = ref<MappingOptions | null>(null)

  /** Whether the caller's plan allows columns to be renamed, cast and grouped. Assumed until the API says otherwise. */
  const canCustomise = computed(() => account.value?.allowance.features.includes('custom_schema') ?? true)
  const canLink = computed(() => account.value?.allowance.features.includes('links') ?? false)
  /** The largest file accepted: this app's own limit, or the API's for this caller when that is lower. */
  const maxUploadBytes = computed(() => Math.min(DEFAULT_MAX_BYTES, account.value?.max_upload_bytes ?? Number.POSITIVE_INFINITY))

  /** Ends the session and goes back to being a guest. What was uploaded stays with the account. */
  async function signOut() {
    try {
      await api.value.signOut()
    } catch (err) {
      accountError.value = toFailure(err, prefs.api).message
      return
    }
    await loadAccount()
  }

  async function loadAccount() {
    accountError.value = null
    try {
      const [me, lists] = await Promise.all([api.value.account(), api.value.mappingOptions()])
      account.value = me
      options.value = lists
      void loadSchemas()
    } catch (err) {
      account.value = null
      accountError.value = toFailure(err, prefs.api).message
    }
  }

  /**
   * The account's schemas, for choosing one to read a worksheet with. Empty for a guest,
   * who keeps none, and when the list cannot be had: it is a convenience, not a need.
   */
  const schemas = ref<SchemaSummary[]>([])
  async function loadSchemas() {
    if (!account.value || account.value.account === 'guest') {
      schemas.value = []
      return
    }
    try {
      schemas.value = (await api.value.schemas({ limit: 200 })).schemas
    } catch {
      schemas.value = []
    }
  }

  // ---- The uploaded file and its sheets ----

  const saved = loadFromStorage(prefs.api)
  const upload = ref<UploadInfo | null>(saved?.upload ?? null)
  const skipped = ref<SkippedSheet[]>(saved?.skipped ?? [])
  // Restored sheets start idle and without rows, which are not kept in the browser: both previews are fetched afresh.
  const sheets = ref<SheetState[]>((saved?.sheets ?? []).map((s) => ({ ...s, loading: false, publishing: false, sourceJson: '', previewJson: '', previewError: null })))
  const active = ref(Math.min(saved?.active ?? 0, Math.max(0, (saved?.sheets.length ?? 1) - 1)))
  const sheet = computed<SheetState | null>(() => sheets.value[active.value] ?? null)

  const uploading = ref(false)
  const uploadProgress = ref(0)
  const uploadError = ref<string | null>(null)

  /** The column being edited (its natural key), and the columns ticked for grouping. */
  const selectedColumn = ref('')
  const checkedColumns = ref<string[]>([])
  /** Whether the selected column's settings are open, below its heading in the table. */
  const editorOpen = ref(false)
  watch(selectedColumn, (source) => {
    if (!source) editorOpen.value = false
  })

  /** Opens a column's settings; asked for again on the column already open, closes them. */
  function editColumn(source: string, toggle = false) {
    if (toggle && editorOpen.value && selectedColumn.value === source) {
      editorOpen.value = false
      return
    }
    selectedColumn.value = source
    editorOpen.value = !!source
  }

  /**
   * The dataset the next upload is for: `into` adds the file's rows to it, `like` starts
   * a new dataset from its settings. Set from the datasets list; cleared by the upload.
   */
  const target = ref<{ mode: 'into' | 'like'; dataset: DatasetSummary } | { mode: 'schema'; schema: SchemaSummary } | null>(null)

  /** Clears the workspace for a file that goes with `dataset`. */
  function aimUpload(mode: 'into' | 'like', dataset: DatasetSummary) {
    reset()
    target.value = { mode, dataset }
  }

  /** Clears the workspace for a file that is read with `schema`, as a new dataset under it. */
  function aimSchema(schema: SchemaSummary) {
    reset()
    target.value = { mode: 'schema', schema }
  }

  /**
   * Gives a schema a name, a description or both, on the API, and shows them on every
   * worksheet open here that is under it. Returns what went wrong, if anything did.
   */
  async function saveSchema(schemaId: string, name: string, description: string): Promise<string | null> {
    try {
      const { schema } = await api.value.updateSchema(schemaId, { name, description })
      const info: SchemaInfo = { id: schema.id, name: schema.name, description: schema.description, custom: schema.custom }
      for (const s of sheets.value) if (s.schema?.id === schemaId) s.schema = info
      if (target.value?.mode === 'schema' && target.value.schema.id === schemaId) target.value = { mode: 'schema', schema }
      void loadSchemas()
      return null
    } catch (err) {
      return toFailure(err, prefs.api).message
    }
  }

  /**
   * Puts a worksheet under a schema that already exists: it is read again with that
   * schema's settings, which replace the ones it had here. Nothing is imported. Returns
   * what went wrong, if anything did.
   */
  async function applySchema(sheetState: SheetState, schemaId: string): Promise<string | null> {
    cancel(sheetState.datasetId)
    try {
      const rows = prefs.previewRows
      const response = await api.value.applySchema(sheetState.datasetId, schemaId, rows)
      const fresh = sheetFromOverview(response.preview, rows)
      fresh.dataset = response.dataset
      fresh.definition = response.definition
      fresh.schema = response.dataset.schema ?? fresh.schema
      fresh.reusedMapping = false
      const at = sheets.value.findIndex((s) => s.datasetId === sheetState.datasetId)
      if (at >= 0) sheets.value.splice(at, 1, fresh)
      void loadSchemas()
      return null
    } catch (err) {
      return toFailure(err, prefs.api).message
    }
  }

  /**
   * Has every other worksheet of the file read with this one's schema, as it stands now:
   * its settings are saved first, so that they are what the others get. Returns the
   * worksheets it did not work for, each with why.
   */
  async function shareSchema(from: SheetState): Promise<{ sheet: string; problem: string }[]> {
    const failed: { sheet: string; problem: string }[] = []
    const label = (s: SheetState) => s.sheet ?? `Sheet ${s.sheetIndex + 1}`
    const current = compile(from)
    if (current.problems.length) return [{ sheet: label(from), problem: 'its own settings need attention first' }]
    try {
      const saved = await api.value.configure(from.datasetId, current.doc, false, prefs.previewRows)
      from.dataset = saved.dataset
      from.schema = saved.dataset.schema ?? from.schema
    } catch (err) {
      return [{ sheet: label(from), problem: toFailure(err, prefs.api).message }]
    }
    const schemaId = from.schema?.id
    if (!schemaId) return [{ sheet: label(from), problem: 'this API does not name its schemas' }]
    for (const other of sheets.value.filter((s) => s.datasetId !== from.datasetId)) {
      const problem = await applySchema(other, schemaId)
      if (problem) failed.push({ sheet: label(other), problem })
    }
    return failed
  }

  /** Checks a file and, if it passes, uploads it and replaces the workspace with its sheets. */
  async function uploadFile(file: File): Promise<boolean> {
    uploadError.value = null
    const check = await checkFile(file, maxUploadBytes.value)
    if (!check.ok) {
      uploadError.value = check.problem ?? 'This file cannot be uploaded.'
      return false
    }
    return take((rows, aimed) => api.value.upload(file, rows, (fraction) => (uploadProgress.value = fraction), aimed))
  }

  /**
   * Has the API fetch the file at a URL and replaces the workspace with its sheets: a
   * direct link to a spreadsheet, or a public share link to a web spreadsheet.
   */
  async function uploadFromUrl(url: string): Promise<boolean> {
    uploadError.value = null
    const address = url.trim()
    if (!/^https?:\/\/\S+$/i.test(address)) {
      uploadError.value = 'Give the whole address, starting with https://.'
      return false
    }
    return take((rows, aimed) => api.value.uploadUrl(address, rows, aimed))
  }

  /** Sends a file or a URL the way `send` does and makes what comes back the workspace. */
  async function take(send: (rows: number, aimed?: { mode: 'into' | 'like' | 'schema'; id: string }) => Promise<UploadResponse>): Promise<boolean> {
    uploading.value = true
    // no fraction to show until something reports one
    uploadProgress.value = 1
    try {
      const rows = prefs.previewRows
      const aimed = !target.value ? undefined : target.value.mode === 'schema' ? { mode: target.value.mode, id: target.value.schema.id } : { mode: target.value.mode, id: target.value.dataset.id }
      const response = await send(rows, aimed)
      cancelAll()
      upload.value = response.upload
      skipped.value = response.skipped
      sheets.value = response.datasets.map((overview) => sheetFromOverview(overview, rows))
      // the sheet that fits the dataset best comes first; the rest are a tab away
      const fits = sheets.value.findIndex((s) => s.compatibility?.compatible)
      active.value = Math.max(0, fits)
      target.value = null
      selectedColumn.value = ''
      checkedColumns.value = []
      if (response.allowance && account.value) account.value.allowance = response.allowance
      return true
    } catch (err) {
      uploadError.value = toFailure(err, prefs.api).message
      return false
    } finally {
      uploading.value = false
    }
  }

  /** Forgets the uploaded file. Data already published stays on the API. */
  function reset() {
    cancelAll()
    upload.value = null
    target.value = null
    skipped.value = []
    sheets.value = []
    active.value = 0
    selectedColumn.value = ''
    checkedColumns.value = []
    uploadError.value = null
  }

  /**
   * Deletes a dataset on the API, rows and all, and drops its worksheet from the
   * workspace if it is open here; the workspace is cleared when that was its last one.
   * Returns what the API took away, or what went wrong.
   */
  async function deleteDataset(datasetId: string): Promise<DeleteResponse | string> {
    cancel(datasetId)
    let outcome: DeleteResponse | null = null
    try {
      outcome = await api.value.deleteDataset(datasetId)
    } catch (err) {
      const failure = toFailure(err, prefs.api)
      // gone already, by another tab or by its expiry: nothing left to delete
      if (failure.status !== 404) return failure.message
    }
    if (target.value && target.value.mode !== 'schema' && target.value.dataset.id === datasetId) target.value = null
    const at = sheets.value.findIndex((s) => s.datasetId === datasetId)
    if (at >= 0) {
      if (sheets.value.length === 1) reset()
      else {
        sheets.value.splice(at, 1)
        selectSheet(Math.min(active.value > at ? active.value - 1 : active.value, sheets.value.length - 1))
      }
    }
    return outcome ?? { deleted: datasetId, collection: { id: '', name: '', current: null, removed: false }, source_removed: false }
  }

  /**
   * Brings a dataset already on the API back as the file being worked on, with the
   * settings saved for it, so that they can be changed and published again. Only while
   * the API still has the source file. Returns what went wrong, if anything did.
   */
  async function openDataset(datasetId: string): Promise<string | null> {
    try {
      const rows = prefs.previewRows
      const { dataset, preview } = await api.value.datasetPreview(datasetId, rows)
      const opened = sheetFromOverview(preview, rows)
      opened.collection = dataset.collection.name
      opened.collectionId = dataset.collection.id
      // its own settings, not ones carried over from an earlier upload of the same sheet
      opened.reusedMapping = false
      opened.dataset = dataset
      opened.schema = dataset.schema ?? opened.schema
      if (dataset.status === 'imported') {
        // as publishing leaves it, so that the endpoint shows as live and unchanged
        opened.published = {
          dataset,
          mode: 'replace',
          rows_imported: dataset.num_rows,
          rows_retained: 0,
          num_rows: dataset.num_rows,
          num_invalid: dataset.num_invalid,
          invalid_rows: [],
          field_spec: preview.field_spec,
          duration_ms: 0,
        }
        opened.publishedJson = JSON.stringify(compile(opened).doc)
      }
      cancelAll()
      upload.value = { id: '', filename: dataset.filename ?? dataset.name, size: 0, source_kind: '', sheets: dataset.sheet ? [dataset.sheet] : [] }
      skipped.value = []
      sheets.value = [opened]
      active.value = 0
      selectedColumn.value = ''
      checkedColumns.value = []
      uploadError.value = null
      return null
    } catch (err) {
      return toFailure(err, prefs.api).message
    }
  }

  function selectSheet(index: number) {
    active.value = index
    selectedColumn.value = ''
    checkedColumns.value = []
  }

  // ---- The live preview ----

  function compile(target: SheetState): Compiled {
    const fieldTypes = Object.fromEntries(target.fieldSpec.map((f) => [f.path, f.type]))
    return compileDraft(target.draft, { customise: canCustomise.value, links: canLink.value, fieldTypes })
  }

  /** The mapping document for the sheet on show, as the widgets have it now. */
  const compiled = computed<Compiled | null>(() => (sheet.value ? compile(sheet.value) : null))
  const docJson = computed(() => (compiled.value ? previewKey(compiled.value.doc, prefs.previewRows) : ''))
  /** The preview sizes on offer: the API's own list where it gives one. */
  const previewSizes = computed(() => options.value?.preview_rows?.options ?? PREVIEW_SIZES)
  /** Whether the settings or the preview size have changed since the preview on show was made. */
  const stale = computed(() => !!sheet.value && docJson.value !== sheet.value.previewJson)

  /** Timers and requests in flight, by dataset: kept out of the state, which is saved to the browser. */
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const requests = new Map<string, AbortController>()

  function cancel(datasetId: string) {
    clearTimeout(timers.get(datasetId))
    timers.delete(datasetId)
    requests.get(datasetId)?.abort()
    requests.delete(datasetId)
  }

  function cancelAll() {
    for (const id of [...timers.keys(), ...requests.keys()]) cancel(id)
  }

  function toProblems(failure: ApiFailure, fieldSources: string[]): SheetProblem[] {
    return failure.errors.map((error) => {
      const field = /^fields\[(\d+)\]/.exec(error.path)
      return { ...error, column: field ? fieldSources[Number(field[1])] : undefined }
    })
  }

  function applyOverview(target: SheetState, overview: SheetOverview) {
    target.columns = overview.columns
    target.patternSuggestions = overview.pattern_suggestions ?? []
    target.rowCount = overview.row_count
    target.headerRow = overview.header_row
    target.dataStart = overview.data_start
  }

  /**
   * Fetches the preview for a sheet with its settings as they stand. When the way the sheet
   * is read has changed, the unmapped columns and rows are fetched first, since the column
   * names themselves may have changed. A newer call cancels one still in flight.
   */
  async function refreshPreview(target: SheetState) {
    cancel(target.datasetId)
    const request = new AbortController()
    requests.set(target.datasetId, request)
    target.loading = true
    let current = compile(target)
    const rows = prefs.previewRows
    try {
      const sourceOnly: MappingDoc = { source: current.doc.source }
      const sourceJson = previewKey(sourceOnly, rows)
      let response = null
      if (sourceJson !== target.sourceJson) {
        response = await api.value.configure(target.datasetId, sourceOnly, true, rows, request.signal)
        applyOverview(target, response.preview)
        target.sourceRows = response.preview.rows
        target.sourceJson = sourceJson
        syncColumns(target.draft, response.preview.columns)
        current = compile(target)
      }
      const json = previewKey(current.doc, rows)
      if (current.problems.length) {
        target.problems = current.problems.map((p) => ({ ...p, column: p.path.startsWith('column:') ? p.path.slice(7) : undefined }))
        target.previewJson = json
        target.previewError = null
        return
      }
      if (!response || json !== sourceJson) response = await api.value.configure(target.datasetId, current.doc, true, rows, request.signal)
      applyOverview(target, response.preview)
      target.rows = response.preview.rows
      target.fieldSpec = response.preview.field_spec
      target.definition = response.definition
      target.dataset = response.dataset
      target.schema = response.dataset.schema ?? target.schema
      target.problems = []
      target.previewError = null
      target.previewJson = json
    } catch (err) {
      if (isCancelled(err)) return
      const failure = toFailure(err, prefs.api)
      target.problems = toProblems(failure, current.fieldSources)
      target.previewError = failure.errors.length ? null : failure.status === 404 ? 'This upload is no longer on the API: it may have expired. Upload the file again.' : failure.message
      // Marked as seen, so that the same settings are not sent again until they change.
      target.previewJson = previewKey(current.doc, rows)
    } finally {
      if (requests.get(target.datasetId) === request) {
        requests.delete(target.datasetId)
        target.loading = false
      }
    }
  }

  /** Fetches the preview once the settings have been left alone for a moment. */
  function schedulePreview(target: SheetState) {
    clearTimeout(timers.get(target.datasetId))
    timers.set(
      target.datasetId,
      setTimeout(() => void refreshPreview(target), PREVIEW_DELAY_MS),
    )
  }

  // Every change to the mapping on show, and every change of sheet, lands here.
  watch(
    [docJson, () => sheet.value?.datasetId, () => prefs.autoPreview],
    () => {
      const target = sheet.value
      if (!target || !stale.value) return
      // The first preview of a sheet is not held back by the preference: there is nothing to show without it.
      if (!target.previewJson) void refreshPreview(target)
      else if (prefs.autoPreview) schedulePreview(target)
    },
    { immediate: true },
  )

  // ---- Publishing ----

  /** Saves the mapping as a schema version and imports every row, which makes the endpoint live. */
  async function publish(target: SheetState, mode?: ImportMode) {
    const current = compile(target)
    if (current.problems.length) return
    cancel(target.datasetId)
    target.publishing = true
    target.publishError = null
    try {
      const configured = await api.value.configure(target.datasetId, current.doc, false, prefs.previewRows)
      target.dataset = configured.dataset
      target.schema = configured.dataset.schema ?? target.schema
      target.definition = configured.definition
      const imported = await api.value.importRows(target.datasetId, mode)
      target.published = imported
      target.dataset = imported.dataset
      target.fieldSpec = imported.field_spec
      target.publishedJson = JSON.stringify(current.doc)
      target.problems = []
      void loadSchemas()
    } catch (err) {
      const failure = toFailure(err, prefs.api)
      target.problems = toProblems(failure, current.fieldSources)
      target.publishError = failure.message
    } finally {
      target.publishing = false
    }
  }

  /** The address of a sheet's rows on the API: live once it has been published. */
  function endpointUrl(target: SheetState): string {
    // by its collection, so that the address stays the same when rows are added later
    return `${prefs.api}/datasets/${target.collectionId ?? target.dataset?.collection.id ?? target.datasetId}`
  }

  // A different API has neither this upload nor, perhaps, the same plan.
  watch(
    () => prefs.api,
    () => {
      reset()
      void loadAccount()
    },
  )

  /** What is kept in the browser, so that a reload returns to the same file and mapping. */
  const persisted = computed<Persisted>(() => ({
    apiBase: prefs.api,
    upload: upload.value,
    skipped: skipped.value,
    // Without the rows: a long preview would not fit in the browser's storage, and they are fetched again anyway.
    sheets: sheets.value.map((s) => ({ ...s, sourceRows: [], rows: [] })),
    active: active.value,
  }))

  return {
    account,
    accountError,
    options,
    canCustomise,
    canLink,
    maxUploadBytes,
    loadAccount,
    signOut,
    upload,
    skipped,
    sheets,
    active,
    sheet,
    uploading,
    uploadProgress,
    uploadError,
    api,
    selectedColumn,
    checkedColumns,
    editorOpen,
    editColumn,
    uploadFile,
    uploadFromUrl,
    target,
    aimUpload,
    aimSchema,
    saveSchema,
    schemas,
    loadSchemas,
    applySchema,
    shareSchema,
    openDataset,
    deleteDataset,
    reset,
    selectSheet,
    compiled,
    previewSizes,
    stale,
    refreshPreview,
    publish,
    endpointUrl,
    persisted,
  }
})

/** Saves the workspace to the browser a moment after each change. */
export function installWorkspacePersistence(store: ReturnType<typeof useWorkspaceStore>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(
    () => store.persisted,
    (state) => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        try {
          if (state.upload) localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
          else localStorage.removeItem(STORAGE_KEY)
        } catch {
          // localStorage unavailable or full: the workspace just won't survive a reload.
        }
      }, 500)
    },
    { deep: true },
  )
}
