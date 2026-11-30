/** Wording shared by the laid-out views of the mapping and the schema. */

export const DATE_STYLES: Record<string, string> = {
  full: 'Date and time, ISO 8601',
  simple: 'Date and time, plain',
  date: 'Date only',
  time: 'Time or duration, hh:mm:ss',
  hm: 'Time or duration, hh:mm',
}

/** How a column or a pattern rule is read, where the mapping says: `number · 2 decimal places`. Empty when it is left as detected. */
export function castText(field: { type?: string; format?: string; precision?: number; datetime?: string }): string {
  const parts = [field.type && field.type !== 'auto' ? field.type : '', field.format ?? '', field.datetime ? (DATE_STYLES[field.datetime] ?? field.datetime) : '']
  if (field.precision !== undefined) parts.push(`${field.precision} decimal ${field.precision === 1 ? 'place' : 'places'}`)
  return parts.filter(Boolean).join(' · ')
}
