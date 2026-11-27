import { defineStore } from 'pinia'

const STORAGE_KEY = 'spread-ui.preferences.v1'

/** Where spreadsheet-api listens when nothing says otherwise: a local build with its usual port. */
const LOCAL_API_BASE = 'http://localhost:3765'

/**
 * Where spreadsheet-api listens for this build: `VITE_API_BASE` from a .env file, which
 * may include a path (`https://example.org/api/`). The Settings page can override it for
 * one browser.
 */
export const DEFAULT_API_BASE: string = (import.meta.env.VITE_API_BASE as string | undefined)?.trim().replace(/\/+$/, '') || LOCAL_API_BASE

export interface PreferencesState {
  /** An address typed under Settings, or empty to use the build's own (`DEFAULT_API_BASE`). */
  apiBase: string
  /** The colour scheme: the system's or browser's own, or one chosen with the switcher. */
  theme: 'system' | 'light' | 'dark'
  /** Whether the JSON preview is fetched again by itself, a moment after a setting changes. */
  autoPreview: boolean
  /** How many levels of the JSON preview start out expanded. */
  jsonDepth: number
  /** How many rows of a worksheet are previewed, in the table and as JSON. */
  previewRows: number
}

function defaults(): PreferencesState {
  return { apiBase: '', theme: 'system', autoPreview: true, jsonDepth: 3, previewRows: 30 }
}

function loadFromStorage(): Partial<PreferencesState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const saved = raw ? (JSON.parse(raw) as Partial<PreferencesState>) : {}
    // Only an address of the user's own is kept. Earlier versions saved the default too,
    // which would pin a browser to it after the build's address changed.
    const typed = (saved.apiBase ?? '').trim().replace(/\/+$/, '')
    if (typed === DEFAULT_API_BASE || typed === LOCAL_API_BASE) saved.apiBase = ''
    return saved
  } catch {
    return {}
  }
}

export const usePreferencesStore = defineStore('preferences', {
  state: (): PreferencesState => ({ ...defaults(), ...loadFromStorage() }),
  getters: {
    /** The API address without a trailing slash, ready to have a path appended. */
    api(state): string {
      return (state.apiBase || DEFAULT_API_BASE).trim().replace(/\/+$/, '')
    },
  },
  actions: {
    persist() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.$state))
      } catch {
        // localStorage unavailable (private mode, quota) — preferences just won't persist.
      }
    },
    resetToDefaults() {
      this.$patch(defaults())
    },
  },
})

export function installPreferencesPersistence(store: ReturnType<typeof usePreferencesStore>) {
  store.$subscribe(() => store.persist())
}
