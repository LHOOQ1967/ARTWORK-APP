const dateOptions: Intl.DateTimeFormatOptions = {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
}

const dateOnlyFormatters = new Map<string, Intl.DateTimeFormat>()

export function formatDisplayDate(value: string | null | undefined, locale?: string): string {
  if (!value) return '—'
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
  const date = new Date(value)
  if (Number.isNaN(date.getTime()) || (dateOnly && date.toISOString().slice(0, 10) !== value)) return '—'
  const resolvedLocale = locale ?? (typeof navigator === 'undefined' ? undefined : navigator.language)
  if (!dateOnly) return new Intl.DateTimeFormat(resolvedLocale, dateOptions).format(date)
  const key = resolvedLocale ?? ''
  let formatter = dateOnlyFormatters.get(key)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(resolvedLocale, { ...dateOptions, timeZone: 'UTC' })
    dateOnlyFormatters.set(key, formatter)
  }
  return formatter.format(date)
}

export function formatDisplayDateTime(value: string | null | undefined, options: { seconds?: boolean } = {}): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat(typeof navigator === 'undefined' ? undefined : navigator.language, {
    ...dateOptions,
    hour: '2-digit',
    minute: '2-digit',
    ...(options.seconds ? { second: '2-digit' } : {}),
  }).format(date)
}
