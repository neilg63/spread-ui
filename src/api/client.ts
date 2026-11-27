import axios, { type AxiosProgressEvent } from 'axios'
import type { AccountInfo, ConfigureResponse, ImportMode, ImportResponse, MappingDoc, MappingError, MappingOptions, UploadResponse } from './types'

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

    /** Sends the file as multipart form data; `onProgress` gets the fraction sent, 0 to 1. `rows` is the preview size. */
    upload(file: File, rows: number, onProgress?: (fraction: number) => void) {
      const form = new FormData()
      form.append('file', file, file.name)
      return call<UploadResponse>(() =>
        http.post('/datasets/upload', form, {
          timeout: 120_000,
          params: { rows },
          onUploadProgress: (event: AxiosProgressEvent) => onProgress?.(event.total ? event.loaded / event.total : 0),
        }),
      )
    },

    /** Validates a mapping and returns a preview of `rows` rows; saved as a schema version unless `dryRun`. */
    configure(datasetId: string, doc: MappingDoc, dryRun: boolean, rows: number, signal?: AbortSignal) {
      return call<ConfigureResponse>(() =>
        http.patch(`/datasets/${encodeURIComponent(datasetId)}/configure`, doc, { params: dryRun ? { dry_run: true, rows } : { rows }, signal }),
      )
    },

    /** Imports every row with the saved mapping. */
    importRows(datasetId: string, mode?: ImportMode) {
      return call<ImportResponse>(() => http.patch(`/datasets/${encodeURIComponent(datasetId)}/import`, mode ? { mode } : {}, { timeout: 300_000 }))
    },
  }
}

export type Api = ReturnType<typeof createApi>
