import axios, { type AxiosProgressEvent } from 'axios'
import type { AccountInfo, ConfigureResponse, DatasetList, DatasetSummary, DeleteResponse, SheetOverview, ImportMode, ImportResponse, MappingDoc, MappingError, MappingOptions, SchemaList, SchemaSummary, UploadResponse } from './types'

/** An API failure: the message to show, plus the mapping problems when the API listed any. */
export class ApiFailure extends Error {
  /** HTTP status, or 0 when the API could not be reached at all. */
  status: number
  /** Problems tied to parts of the mapping document (`error: "invalid_mapping"`). */
  errors: MappingError[]
  constructor(message: string, status = 0, errors: MappingError[] = []) {
    super(message)
    this.name = 'ApiFailure'
    this.status = status
    this.errors = errors
  }
}

interface ApiErrorBody {
  error?: string
  message?: string
  errors?: MappingError[]
}

/** Whether a request was cancelled on purpose, because a newer one replaced it. */
export function isCancelled(err: unknown): boolean {
  return axios.isCancel(err)
}

export function toFailure(err: unknown, apiBase = ''): ApiFailure {
  if (err instanceof ApiFailure) return err
  if (axios.isAxiosError(err)) {
    const status = err.response?.status ?? 0
    const body = err.response?.data as ApiErrorBody | string | undefined
    if (typeof body === 'string' && body) return new ApiFailure(body, status)
    if (body && typeof body === 'object') {
      const retry = err.response?.headers?.['retry-after']
      const message = body.message || body.error || err.message
      return new ApiFailure(status === 429 && retry ? `${message} (retry in ${retry}s)` : message, status, body.errors ?? [])
    }
    if (!err.response) return new ApiFailure(`Could not reach the API${apiBase ? ` at ${apiBase}` : ''}. Is spreadsheet-api running, and is the address under Settings right?`)
    return new ApiFailure(`HTTP ${status}: ${err.message}`, status)
  }
  return new ApiFailure(err instanceof Error ? err.message : String(err))
}

/** The calls this app makes, against one API address. Every failure is thrown as an `ApiFailure`. */
export function createApi(baseURL: string) {
  const http = axios.create({ baseURL, timeout: 30_000 })

  async function call<T>(request: () => Promise<{ data: T }>): Promise<T> {
    try {
      return (await request()).data
    } catch (err) {
      if (isCancelled(err)) throw err
      throw toFailure(err, baseURL)
    }
  }

  return {
    account: () => call<AccountInfo>(() => http.get('/auth/me')),
    signOut: () => call<unknown>(() => http.post('/auth/logout')),
    mappingOptions: () => call<MappingOptions>(() => http.get('/mapping/options')),

    /** The account's datasets: newest first unless `sort` is `created_at`; `status` is one or several with commas between. */
    datasets: (params: { page?: number; limit?: number; sort?: 'created_at' | '-created_at'; status?: string }) =>
      call<DatasetList>(() => http.get('/datasets', { params })),

    /** A dataset re-read from its source file with the mapping saved for it; fails once the file is gone. */
    datasetPreview(datasetId: string, rows: number) {
      return call<{ dataset: DatasetSummary; preview: SheetOverview }>(() => http.get(`/datasets/${encodeURIComponent(datasetId)}/preview`, { params: { rows }, timeout: 120_000 }))
    },

    /**
     * Sends the file as multipart form data; `onProgress` gets the fraction sent, 0 to 1. `rows` is the preview size.
     * With a `target`, the file is added to that dataset (`into`), starts from its settings (`like`), or is read with that schema (`schema`).
     */
    upload(file: File, rows: number, onProgress?: (fraction: number) => void, target?: { mode: 'into' | 'like' | 'schema'; id: string }) {
      const form = new FormData()
      form.append('file', file, file.name)
      return call<UploadResponse>(() =>
        http.post('/datasets/upload', form, {
          timeout: 120_000,
          params: target ? { rows, [target.mode]: target.id } : { rows },
          onUploadProgress: (event: AxiosProgressEvent) => onProgress?.(event.total ? event.loaded / event.total : 0),
        }),
      )
    },

    /**
     * Has the API download the file at `url` in place of an upload: a direct link to a spreadsheet, or a public
     * share link to a web spreadsheet. `target` is as for `upload`.
     */
    uploadUrl(url: string, rows: number, target?: { mode: 'into' | 'like' | 'schema'; id: string }) {
      return call<UploadResponse>(() => http.post('/datasets/upload', { url }, { timeout: 150_000, params: target ? { rows, [target.mode]: target.id } : { rows } }))
    },

    /** Validates a mapping and returns a preview of `rows` rows; saved as a schema version unless `dryRun`. */
    configure(datasetId: string, doc: MappingDoc, dryRun: boolean, rows: number, signal?: AbortSignal) {
      return call<ConfigureResponse>(() =>
        http.patch(`/datasets/${encodeURIComponent(datasetId)}/configure`, doc, { params: dryRun ? { dry_run: true, rows } : { rows }, signal }),
      )
    },

    /** The account's schemas, the most recently changed first. */
    schemas: (params: { page?: number; limit?: number }) => call<SchemaList>(() => http.get('/schemas', { params })),

    /** Puts a dataset under a schema that already exists and reads its worksheet with that schema's settings. */
    applySchema(datasetId: string, schema: string, rows: number) {
      return call<ConfigureResponse>(() => http.patch(`/datasets/${encodeURIComponent(datasetId)}/schema`, { schema }, { params: { rows }, timeout: 120_000 }))
    },

    /** Names or describes a schema; an empty description clears it. */
    updateSchema(schemaId: string, body: { name?: string; description?: string }) {
      return call<{ schema: SchemaSummary }>(() => http.patch(`/schemas/${encodeURIComponent(schemaId)}`, body))
    },

    /** Removes a schema nothing uses any more. */
    deleteSchema(schemaId: string) {
      return call<{ deleted: string }>(() => http.delete(`/schemas/${encodeURIComponent(schemaId)}`))
    },

    /** Removes a dataset and its rows for good. */
    deleteDataset(datasetId: string) {
      return call<DeleteResponse>(() => http.delete(`/datasets/${encodeURIComponent(datasetId)}`))
    },

    /** Imports every row with the saved mapping. */
    importRows(datasetId: string, mode?: ImportMode) {
      return call<ImportResponse>(() => http.patch(`/datasets/${encodeURIComponent(datasetId)}/import`, mode ? { mode } : {}, { timeout: 300_000 }))
    },
  }
}

export type Api = ReturnType<typeof createApi>
