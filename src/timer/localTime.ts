/**
 * Local dates, UTC offsets and times of day in a named IANA time zone (spec 4,
 * D-10), with the built-in Intl API. Nothing here uses the machine's own time
 * zone, so the device zone is always passed in and tests can name any zone.
 */

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone)
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
    formatters.set(timeZone, formatter)
  }
  return formatter
}

interface LocalParts {
  readonly year: number
  readonly month: number
  readonly day: number
  readonly hour: number
  readonly minute: number
  readonly second: number
}

function localParts(instant: number, timeZone: string): LocalParts {
  const parts = formatterFor(timeZone).formatToParts(instant)
  const part = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((p) => p.type === type)?.value)
  return {
    year: part('year'),
    month: part('month'),
    day: part('day'),
    hour: part('hour'),
    minute: part('minute'),
    second: part('second'),
  }
}

const pad = (value: number, length: number): string => String(value).padStart(length, '0')

/**
 * Whether Intl knows the time zone. Offsets such as "+05:30" are refused: a
 * session stores a zone name, so its local dates stay right across daylight
 * saving changes.
 *
 * The name is checked but never rewritten: Intl's own name for a zone can be
 * an old alias (Node reports "Asia/Kolkata" as "Asia/Calcutta"), and a
 * session keeps the zone exactly as the device reported it.
 */
export function isTimeZone(timeZone: string): boolean {
  if (/^[+-]/.test(timeZone)) {
    return false
  }
  try {
    formatterFor(timeZone)
    return true
  } catch {
    return false
  }
}

/** The local calendar date (YYYY-MM-DD) at an instant in a time zone. Throws a RangeError for an unknown zone. */
export function localDateIn(instant: number, timeZone: string): string {
  const { year, month, day } = localParts(instant, timeZone)
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`
}

/**
 * The zone's offset from UTC at an instant, in minutes: local time minus UTC,
 * so -300 for Toronto in winter and +330 for Kolkata. Throws a RangeError for
 * an unknown zone.
 */
export function utcOffsetMinutesIn(instant: number, timeZone: string): number {
  const p = localParts(instant, timeZone)
  const localAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  const wholeSecond = Math.floor(instant / 1000) * 1000
  return Math.round((localAsUtc - wholeSecond) / 60_000)
}

const clockFormatters = new Map<string, Intl.DateTimeFormat>()

/**
 * The time of day at an instant in a time zone, written the way `locale`
 * writes it (D-175): "1:40 PM", "1:40 p.m.", "13:40". Undefined is the
 * browser's own locale. Some locales put a narrow no-break space (U+202F)
 * before PM. Throws a RangeError for an unknown zone.
 */
export function clockTimeIn(instant: number, timeZone: string, locale: string | undefined): string {
  const key = `${locale ?? ''} ${timeZone}`
  let formatter = clockFormatters.get(key)
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, { timeZone, timeStyle: 'short' })
    clockFormatters.set(key, formatter)
  }
  return formatter.format(instant)
}
