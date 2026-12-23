import { describe, expect, it } from 'vitest'
import { clockTimeIn, isTimeZone, localDateIn, utcOffsetMinutesIn } from './localTime.ts'

const at = (iso: string): number => Date.parse(iso)

// Spec 4 and 14: the local date comes from the device's zone, including on
// daylight saving days (23 and 25 hours long) and half-hour zones.

describe('America/Toronto on 2026-03-08 (spring forward: 02:00 EST becomes 03:00 EDT)', () => {
  it.each([
    { utc: '2026-03-08T04:59:59Z', localDate: '2026-03-07', offset: -300 },
    { utc: '2026-03-08T05:00:00Z', localDate: '2026-03-08', offset: -300 },
    { utc: '2026-03-08T06:59:59Z', localDate: '2026-03-08', offset: -300 },
    { utc: '2026-03-08T07:00:00Z', localDate: '2026-03-08', offset: -240 },
    { utc: '2026-03-09T03:59:59Z', localDate: '2026-03-08', offset: -240 },
    { utc: '2026-03-09T04:00:00Z', localDate: '2026-03-09', offset: -240 },
  ])('$utc is local date $localDate at UTC$offset min', ({ utc, localDate, offset }) => {
    expect(localDateIn(at(utc), 'America/Toronto')).toBe(localDate)
    expect(utcOffsetMinutesIn(at(utc), 'America/Toronto')).toBe(offset)
  })

  it('the local day is 23 hours long', () => {
    expect(at('2026-03-09T04:00:00Z') - at('2026-03-08T05:00:00Z')).toBe(23 * 3_600_000)
  })
})

describe('America/Toronto on 2026-11-01 (fall back: 02:00 EDT becomes 01:00 EST)', () => {
  it.each([
    { utc: '2026-11-01T03:59:59Z', localDate: '2026-10-31', offset: -240 },
    { utc: '2026-11-01T04:00:00Z', localDate: '2026-11-01', offset: -240 },
    { utc: '2026-11-01T05:59:59Z', localDate: '2026-11-01', offset: -240 },
    { utc: '2026-11-01T06:00:00Z', localDate: '2026-11-01', offset: -300 },
    { utc: '2026-11-02T04:59:59Z', localDate: '2026-11-01', offset: -300 },
    { utc: '2026-11-02T05:00:00Z', localDate: '2026-11-02', offset: -300 },
  ])('$utc is local date $localDate at UTC$offset min', ({ utc, localDate, offset }) => {
    expect(localDateIn(at(utc), 'America/Toronto')).toBe(localDate)
    expect(utcOffsetMinutesIn(at(utc), 'America/Toronto')).toBe(offset)
  })

  it('the local day is 25 hours long', () => {
    expect(at('2026-11-02T05:00:00Z') - at('2026-11-01T04:00:00Z')).toBe(25 * 3_600_000)
  })
})

describe('Asia/Kolkata (+05:30, no daylight saving)', () => {
  it.each([
    { utc: '2026-12-08T18:29:59Z', localDate: '2026-12-08' },
    { utc: '2026-12-08T18:30:00Z', localDate: '2026-12-09' },
    { utc: '2026-06-15T12:00:00Z', localDate: '2026-06-15' },
  ])('$utc is local date $localDate at UTC+330 min', ({ utc, localDate }) => {
    expect(localDateIn(at(utc), 'Asia/Kolkata')).toBe(localDate)
    expect(utcOffsetMinutesIn(at(utc), 'Asia/Kolkata')).toBe(330)
  })
})

describe('isTimeZone', () => {
  it('accepts IANA zones', () => {
    expect(isTimeZone('America/Toronto')).toBe(true)
    expect(isTimeZone('Asia/Kolkata')).toBe(true)
    expect(isTimeZone('UTC')).toBe(true)
  })

  it('refuses unknown zones, empty strings and bare offsets', () => {
    expect(isTimeZone('Mars/Olympus_Mons')).toBe(false)
    expect(isTimeZone('')).toBe(false)
    expect(isTimeZone('+05:30')).toBe(false)
    expect(isTimeZone('-05:00')).toBe(false)
  })
})

// D-175: a session's start time, in the time zone it started in.
describe('clockTimeIn', () => {
  /** Some locales put a narrow no-break space (U+202F) before PM; which ones depends on the version of the browser, or of Node. */
  const plain = (text: string): string => text.replaceAll('\u202f', ' ')

  it.each([
    ['en-US', '1:40 PM', '9:05 AM'],
    ['en-CA', '1:40 p.m.', '9:05 a.m.'],
    ['de-DE', '13:40', '09:05'],
  ])('writes the time as %s does: %s and %s', (locale, afternoon, morning) => {
    expect(plain(clockTimeIn(at('2026-12-08T18:40:00Z'), 'America/Toronto', locale))).toBe(afternoon)
    expect(plain(clockTimeIn(at('2026-12-08T14:05:59Z'), 'America/Toronto', locale))).toBe(morning)
  })

  it('in the zone it is given, daylight saving included', () => {
    const instant = at('2026-12-08T18:40:00Z')
    expect(clockTimeIn(instant, 'Asia/Tokyo', 'de-DE')).toBe('03:40')
    expect(clockTimeIn(instant, 'Asia/Kolkata', 'de-DE')).toBe('00:10')
    expect(clockTimeIn(at('2026-03-08T06:59:00Z'), 'America/Toronto', 'de-DE')).toBe('01:59')
    expect(clockTimeIn(at('2026-03-08T07:00:00Z'), 'America/Toronto', 'de-DE')).toBe('03:00')
  })

  it('without a locale, writes it as the browser does', () => {
    const own = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', timeStyle: 'short' }).format(at('2026-12-08T18:40:00Z'))
    expect(clockTimeIn(at('2026-12-08T18:40:00Z'), 'UTC', undefined)).toBe(own)
  })
})
