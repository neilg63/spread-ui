/**
 * Checks made on a chosen file before anything is sent: its extension, its size, and
 * whether its first bytes look like the format the extension claims. The API runs its own
 * checks too; these only spare an upload that could never succeed.
 */

/** How the contents of a format begin. */
type Container = 'zip' | 'ole' | 'text'

interface FormatRule {
  ext: string
  label: string
  container: Container
}

/** The formats spreadsheet-api accepts (`storage_extension` in its `sheet/reader.rs`). */
export const FORMATS: FormatRule[] = [
  { ext: 'xlsx', label: 'Excel workbook', container: 'zip' },
  { ext: 'xlsm', label: 'Excel macro-enabled workbook', container: 'zip' },
  { ext: 'xlsb', label: 'Excel binary workbook', container: 'zip' },
  { ext: 'xls', label: 'Excel 97–2004 workbook', container: 'ole' },
  { ext: 'ods', label: 'OpenDocument spreadsheet', container: 'zip' },
  { ext: 'csv', label: 'Comma-separated values', container: 'text' },
  { ext: 'tsv', label: 'Tab-separated values', container: 'text' },
  { ext: 'tab', label: 'Tab-separated values', container: 'text' },
  { ext: 'ssv', label: 'Semicolon-separated values', container: 'text' },
  { ext: 'scsv', label: 'Semicolon-separated values', container: 'text' },
  { ext: 'txt', label: 'Delimited text', container: 'text' },
]

/** The extensions named in the widget; the rest of `FORMATS` are accepted aliases. */
export const SHOWN_EXTENSIONS = ['xlsx', 'xlsm', 'xls', 'xlsb', 'ods', 'csv', 'tsv', 'ssv']

/** For the file picker's `accept` attribute. */
export const ACCEPT = FORMATS.map((f) => `.${f.ext}`).join(',')

/** The upload limit this app enforces, before the API's own limit for the caller is known. */
export const DEFAULT_MAX_BYTES = Math.round((Number(import.meta.env.VITE_MAX_UPLOAD_MB) || 5) * 1024 * 1024)

export function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf('.')
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : ''
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  const mb = bytes / (1024 * 1024)
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`
}

const ZIP = [0x50, 0x4b] // "PK"
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((byte, i) => bytes[i] === byte)
}

/**
 * What a file that is not the workbook its name claims really is, where that can be told.
 * Some web services offer "Excel" downloads that are a web page or XML under an .xls name:
 * Excel opens them with a warning, but they hold no workbook to read.
 */
function disguise(bytes: Uint8Array, ext: string): string | null {
  if (bytes.includes(0)) return null
  const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '').trimStart().toLowerCase()
  const elsewhere = 'If the site you got it from also offers CSV or a real Excel file, use that; otherwise open it in a spreadsheet program and save it as .ods or .xlsx.'
  if (text.includes('urn:schemas-microsoft-com:office:spreadsheet') || (text.startsWith('<?xml') && text.includes('<workbook'))) {
    return `This is an Excel 2003 XML file named .${ext}, which is not read here. ${elsewhere}`
  }
  if (/^<(!doctype html|html|head|body|table|meta)\b/.test(text) || (text.startsWith('<') && /<(html|table)\b/.test(text))) {
    return `This is an HTML file (a web page) saved with a .${ext} name, not a workbook. ${elsewhere}`
  }
  if (text.startsWith('<?xml')) return `This is an XML file named .${ext}, not a workbook. ${elsewhere}`
  return null
}

/** Null when the bytes fit the container, otherwise what is wrong with them. */
function containerProblem(bytes: Uint8Array, rule: FormatRule): string | null {
  switch (rule.container) {
    case 'zip':
      return startsWith(bytes, ZIP) ? null : (disguise(bytes, rule.ext) ?? `This does not look like a real .${rule.ext} file (${rule.label}): it may be damaged, or another format renamed.`)
    case 'ole':
      // Files saved as .xls are sometimes really xlsx, which the API reads all the same.
      return startsWith(bytes, OLE) || startsWith(bytes, ZIP) ? null : (disguise(bytes, rule.ext) ?? `This does not look like a real .xls file: it may be damaged, or another format renamed.`)
    case 'text': {
      if (startsWith(bytes, ZIP) || startsWith(bytes, OLE)) return `This is a spreadsheet workbook, not delimited text: rename it with its real extension (.xlsx, .xls or .ods).`
      const really = disguise(bytes, rule.ext)
      if (really) return really.replace('not a workbook', 'not delimited text')
      // UTF-16 text is full of zero bytes; the API reads UTF-8.
      if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return 'This text file is UTF-16 encoded: save it as UTF-8 first.'
      if (bytes.includes(0)) return `This does not look like a text file: .${rule.ext} files must be plain delimited text.`
      return null
    }
  }
}

export interface FileCheck {
  ok: boolean
  /** Why the file was turned down. */
  problem?: string
}

/** Decides whether `file` is worth sending, reading only its first few kilobytes. */
export async function checkFile(file: File, maxBytes: number): Promise<FileCheck> {
  const ext = extensionOf(file.name)
  const rule = FORMATS.find((f) => f.ext === ext)
  if (!rule) {
    const named = ext ? `.${ext} files are not supported` : 'The file has no extension'
    return { ok: false, problem: `${named}. Use ${SHOWN_EXTENSIONS.map((e) => `.${e}`).join(', ')}.` }
  }
  if (file.size === 0) return { ok: false, problem: 'The file is empty.' }
  if (file.size > maxBytes) return { ok: false, problem: `The file is ${formatBytes(file.size)}: the limit is ${formatBytes(maxBytes)}.` }
  let head: Uint8Array
  try {
    head = new Uint8Array(await file.slice(0, 4096).arrayBuffer())
  } catch {
    return { ok: false, problem: 'The file could not be read. Is it a folder, or has it been moved?' }
  }
  const problem = containerProblem(head, rule)
  return problem ? { ok: false, problem } : { ok: true }
}
