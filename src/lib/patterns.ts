/**
 * Pattern rules as the rule widget needs to understand them: which columns a source
 * pattern matches, which targets suit it, and the shape a target gives. This follows
 * spreadsheet-api's src/sheet/key_pattern.rs, which has the last word: what is shown here
 * is a guide while typing, and the API reports anything it will not accept.
 */

/** One piece of a source pattern: text every matching column shares, or a placeholder. */
export type SourcePart = { literal: string } | { capture: string; int: boolean }

/** The name of a placeholder nothing refers to: `*` and `[]`. */
const ANONYMOUS = '*'

function isCapture(part: SourcePart): part is { capture: string; int: boolean } {
  return 'capture' in part
}

/**
 * Splits a source pattern into shared text and placeholders. Null when it is not a
 * usable pattern: no placeholder, no shared text, two placeholders side by side, a name
 * used twice or an unclosed bracket.
 */
export function parseSource(source: string): SourcePart[] | null {
  const text = source.trim().toLowerCase()
  const parts: SourcePart[] = []
  let literal = ''
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    let found: { capture: string; int: boolean } | null = null
    let consumed = 1
    if (ch === '*') {
      found = { capture: ANONYMOUS, int: false }
    } else if (ch === '[' || ch === '{') {
      const close = text.indexOf(ch === '[' ? ']' : '}', i)
      if (close < 0) return null
      const name = text.slice(i + 1, close)
      if (!name && ch === '{') return null
      found = name ? { capture: name, int: ch === '[' } : { capture: ANONYMOUS, int: false }
      consumed = close - i + 1
    }
    if (!found) {
      literal += ch
      i += 1
      continue
    }
    const last = parts[parts.length - 1]
    if (literal) {
      parts.push({ literal })
      literal = ''
    } else if (last && isCapture(last)) {
      return null
    }
    const name = found.capture
    if (name !== ANONYMOUS && parts.some((p) => isCapture(p) && p.capture === name)) return null
    parts.push(found)
    i += consumed
  }
  if (literal) parts.push({ literal })
  return parts.some(isCapture) && parts.some((p) => !isCapture(p)) ? parts : null
}

/** The named placeholders of a pattern, in order. */
export function captureNames(parts: SourcePart[]): string[] {
  return parts.filter(isCapture).map((p) => p.capture).filter((name) => name !== ANONYMOUS)
}

/** A placeholder is never empty and takes as little as it can. */
function matchParts(parts: SourcePart[], text: string, out: string[]): boolean {
  if (!parts.length) return text === ''
  const [first, ...rest] = parts
  if (!isCapture(first)) return text.startsWith(first.literal) && matchParts(rest, text.slice(first.literal.length), out)
  const next = rest[0]
  if (!next) {
    if (!text) return false
    out.push(text)
    return true
  }
  if (isCapture(next)) return false
  for (let pos = text.indexOf(next.literal, 1); pos > 0; pos = text.indexOf(next.literal, pos + 1)) {
    out.push(text.slice(0, pos))
    if (matchParts(rest, text.slice(pos), out)) return true
    out.pop()
  }
  return false
}

export interface PatternMatch {
  column: string
  /** What each named placeholder stands for in this column's name. */
  captures: Record<string, string | number>
  /** The column's name cut where the pattern cuts it, for showing which part is which. */
  pieces: { text: string; capture: boolean }[]
}

/** The columns a pattern matches, in sheet order. */
export function matchColumns(parts: SourcePart[], columns: string[]): PatternMatch[] {
  const matches: PatternMatch[] = []
  for (const column of columns) {
    const values: string[] = []
    if (!matchParts(parts, column.toLowerCase(), values)) continue
    const captures: Record<string, string | number> = {}
    let v = 0
    const pieces = parts.map((part) => {
      if (!isCapture(part)) return { text: part.literal, capture: false }
      const value = values[v++]
      if (part.capture !== ANONYMOUS) captures[part.capture] = part.int && /^-?\d+$/.test(value) ? Number(value) : value
      return { text: value, capture: true }
    })
    matches.push({ column, captures, pieces })
  }
  return matches
}

/**
 * Carries a renamed placeholder over to the target: changing `sales_{name}` to
 * `sales_{region}` turns `sales.{name}` into `sales.{region}`. The target comes back
 * unchanged unless the two patterns have their placeholders in the same places.
 */
export function followRename(before: string, after: string, target: string): string {
  const was = parseSource(before)?.filter(isCapture)
  const now = parseSource(after)?.filter(isCapture)
  if (!was || !now || was.length !== now.length) return target
  let renamed = target
  for (const [i, old] of was.entries()) {
    const name = now[i].capture
    if (old.capture === name || old.capture === ANONYMOUS || name === ANONYMOUS) continue
    renamed = renamed.split(`{${old.capture}}`).join(`{${name}}`)
  }
  return renamed
}

export interface TargetChoice {
  target: string
  label: string
}

function plural(name: string): string {
  return name.endsWith('s') ? name : `${name}s`
}

/** The targets that suit a source pattern, one for each shape the columns can take. */
export function targetChoices(parts: SourcePart[]): TargetChoice[] {
  const base =
    parts
      .filter((p): p is { literal: string } => !isCapture(p))
      .map((p) => p.literal.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '').replace(/[^a-z0-9_]+/g, '_'))
      .filter(Boolean)
      .join('_') || 'items'
  const name = captureNames(parts)[0]
  const choices: TargetChoice[] = []
  if (name) choices.push({ target: `${base}.{${name}}`, label: `An object with a key for each ${name}` })
  choices.push({ target: `${plural(base)}[]`, label: 'A list of the values' })
  if (name) {
    choices.push({ target: `${base}[].{${name}}{value}`, label: `A list of objects, each with its ${name} and value` })
    choices.push({ target: `${base}_{${name}}`, label: 'Separate fields, renamed' })
  }
  return choices
}

// ---- The shape a target gives ----

class Leaf {
  readonly column: string
  constructor(column: string) {
    this.column = column
  }
}
type Shape = Leaf | string | number | Shape[] | { [key: string]: Shape }

type TargetToken = { key: string } | { list: string } | { braces: string[] }

function parseTarget(target: string): TargetToken[] | null {
  const tokens: TargetToken[] = []
  // the dot between a list and its item may be left out: sales[]{cc}{value}
  for (const segment of target.trim().replace(/\[\]\{/g, '[].{').split('.')) {
    if (!segment) return null
    if (segment.endsWith('[]') && segment.length > 2) {
      tokens.push({ list: segment.slice(0, -2) })
    } else if (/^(\{[^{}]+\})+$/.test(segment)) {
      tokens.push({ braces: [...segment.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]) })
    } else {
      tokens.push({ key: segment })
    }
  }
  return tokens
}

class TargetProblem extends Error {}

function fill(template: string, match: PatternMatch): string {
  if (/[{}]/.test(template.replace(/\{[^{}]+\}/g, ''))) throw new TargetProblem('The target has an unclosed { or }.')
  return template.replace(/\{([^{}]+)\}/g, (_, name: string) => {
    if (!(name in match.captures)) throw new TargetProblem(`The target refers to {${name}}, which the column pattern does not capture.`)
    return String(match.captures[name])
  })
}

function child(parent: { [key: string]: Shape }, key: string): { [key: string]: Shape } {
  const existing = parent[key]
  if (existing && typeof existing === 'object' && !Array.isArray(existing) && !(existing instanceof Leaf)) return existing
  return (parent[key] = {})
}

function place(root: { [key: string]: Shape }, tokens: TargetToken[], match: PatternMatch) {
  let at = root
  for (const [i, token] of tokens.entries()) {
    const last = i === tokens.length - 1
    if ('key' in token) {
      const key = fill(token.key, match)
      if (last) at[key] = new Leaf(match.column)
      else at = child(at, key)
    } else if ('list' in token) {
      const name = fill(token.list, match)
      const list = Array.isArray(at[name]) ? (at[name] as Shape[]) : (at[name] = [] as Shape[])
      if (last) {
        list.push(new Leaf(match.column))
        return
      }
      const next = tokens[i + 1]
      if (!('braces' in next) || i + 2 !== tokens.length) throw new TargetProblem(`After ${name}[] comes the item, as in ${name}[].{year}{value}.`)
      const [label, ...fields] = next.braces
      if (!(label in match.captures)) throw new TargetProblem(`{${label}} labels each item of the list, so the column pattern has to capture it.`)
      const value = fields.pop()
      if (!value || value in match.captures || fields.some((f) => !(f in match.captures))) {
        throw new TargetProblem(`Name the field the cell's value goes in, as in ${name}[].{${label}}{value}.`)
      }
      const same = (item: Shape) => typeof item === 'object' && !Array.isArray(item) && !(item instanceof Leaf) && item[label] === match.captures[label]
      let item = list.find(same) as { [key: string]: Shape } | undefined
      if (!item) list.push((item = { [label]: match.captures[label] }))
      for (const field of fields) item[field] = match.captures[field]
      item[value] = new Leaf(match.column)
      return
    } else {
      const [name] = token.braces
      if (!last || token.braces.length !== 1) throw new TargetProblem('A {placeholder} on its own has to be the last part of the target.')
      if (!(name in match.captures)) throw new TargetProblem(`The target refers to {${name}}, which the column pattern does not capture.`)
      at[String(match.captures[name])] = new Leaf(match.column)
    }
  }
}

/**
 * Where a target puts one matched column, short enough for a heading: `food.group`,
 * `filenames[]`, `sales[de].value`. Null when the target does not fit the pattern.
 */
export function targetPath(target: string, match: PatternMatch): string | null {
  const tokens = target.trim() ? parseTarget(target) : null
  if (!tokens) return null
  try {
    const path: string[] = []
    for (const [i, token] of tokens.entries()) {
      if ('key' in token) {
        path.push(fill(token.key, match))
      } else if ('list' in token) {
        const next = tokens[i + 1]
        if (!next) {
          path.push(`${fill(token.list, match)}[]`)
        } else {
          if (!('braces' in next) || !(next.braces[0] in match.captures) || next.braces.length < 2) return null
          path.push(`${fill(token.list, match)}[${match.captures[next.braces[0]]}]`, next.braces[next.braces.length - 1])
        }
        break
      } else {
        if (!(token.braces[0] in match.captures)) return null
        path.push(String(match.captures[token.braces[0]]))
      }
    }
    return path.join('.')
  } catch (error) {
    if (error instanceof TargetProblem) return null
    throw error
  }
}

function render(shape: Shape): string {
  if (shape instanceof Leaf) return `‹${shape.column}›`
  if (typeof shape !== 'object') return JSON.stringify(shape)
  if (Array.isArray(shape)) return `[${shape.map(render).join(', ')}]`
  return `{ ${Object.entries(shape).map(([key, value]) => `${JSON.stringify(key)}: ${render(value)}`).join(', ')} }`
}

/** The most columns the shape spells out before it trails off. */
const SHAPE_COLUMNS = 4

/**
 * One line of JSON showing where a target puts the matched columns, with their names in
 * place of values, or what is wrong with the target.
 */
export function targetShape(target: string, matches: PatternMatch[]): { shape: string } | { problem: string } {
  const tokens = target.trim() ? parseTarget(target) : null
  if (!tokens) return { problem: target.trim() ? 'The target has an empty part.' : 'Choose where the columns go.' }
  const root: { [key: string]: Shape } = {}
  try {
    for (const match of matches.slice(0, SHAPE_COLUMNS)) place(root, tokens, match)
  } catch (error) {
    if (error instanceof TargetProblem) return { problem: error.message }
    throw error
  }
  const more = matches.length > SHAPE_COLUMNS ? `  … and ${matches.length - SHAPE_COLUMNS} more` : ''
  return { shape: render(root).slice(2, -2) + more }
}
