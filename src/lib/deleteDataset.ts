import { useDialog, useToast } from 'buefy'
import { useWorkspaceStore } from '../stores/workspace'

/** What the question and the notice afterwards say about the dataset. */
export interface Doomed {
  id: string
  name: string
  /** Whether its rows are being served: an upload never published has none to lose. */
  published: boolean
  rows: number
  /** Its number among the imports of its collection; above 1, an earlier import is there to fall back to. */
  series?: number | null
  /** Said after the main sentence, e.g. that the file's other worksheets stay. */
  also?: string
}

function escaped(text: string): string {
  // the dialog shows its message as HTML
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

/**
 * Asks before deleting a dataset, deletes it, and says what happened. `ask` resolves
 * true once the dataset is gone, false when the reader backed out or the API refused.
 */
export function useDeleteDataset() {
  const store = useWorkspaceStore()
  const dialog = useDialog()
  const toast = useToast()

  function ask(doomed: Doomed): Promise<boolean> {
    const name = `<strong>${escaped(doomed.name)}</strong>`
    const loses = doomed.published
      ? `Its ${doomed.rows.toLocaleString()} ${doomed.rows === 1 ? 'row is' : 'rows are'} removed from the API and ${
          (doomed.series ?? 1) > 1 ? 'its address goes back to serving the import before this one.' : 'its address stops working.'
        }`
      : 'It has not been published, so only the upload and its settings are removed.'
    return new Promise((resolve) => {
      dialog?.confirm({
        title: 'Delete dataset',
        message: `<p>Delete ${name}? ${loses}</p>${doomed.also ? `<p>${escaped(doomed.also)}</p>` : ''}<p>This cannot be undone.</p>`,
        type: 'is-danger',
        hasIcon: true,
        icon: 'delete-alert-outline',
        confirmText: 'Delete',
        cancelText: 'Keep it',
        ariaRole: 'alertdialog',
        ariaModal: true,
        onCancel: () => resolve(false),
        onConfirm: async () => {
          const outcome = await store.deleteDataset(doomed.id)
          if (typeof outcome === 'string') {
            toast?.open({ message: `Not deleted: ${outcome}`, type: 'is-danger', duration: 6000, position: 'is-bottom' })
            resolve(false)
            return
          }
          const after = outcome.collection.current ? ' The import before it is served again.' : ''
          toast?.open({ message: `${doomed.name} was deleted.${after}`, type: 'is-success', duration: 4000, position: 'is-bottom' })
          resolve(true)
        },
      })
    })
  }

  return { ask }
}
