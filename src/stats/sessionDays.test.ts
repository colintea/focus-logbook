import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { minutes, sessionOn, type SessionOptions } from '../testing/sessions.ts'
import { AZ_104, READING_DELETED, WRITING } from '../testing/tags.ts'
import type { SessionRecord } from '../timer/session.ts'
import { addDays } from './dates.ts'
import { type HistoryHalf, historyHalf, historyNumbers } from './history.ts'
import { dayName, isNearEnd, type SessionDays, sessionDays, type SessionDaysFrom, withNextMonth } from './sessionDays.ts'

// The list in History (slice R7b; spec 5; D-153, D-175, D-181 to D-183). The
// numbers in the names (D1 to H3) are the checks in the slice's brief. This
// file runs under America/Toronto, like dates.test.ts: a local date read as a
// Date would fall on the day before.
const machineZone = process.env.TZ

beforeAll(() => {
  process.env.TZ = 'America/Toronto'
})

afterAll(() => {
  if (machineZone === undefined) {
    delete process.env.TZ
  } else {
    process.env.TZ = machineZone
  }
})

/** A Monday. */
const TODAY = '2026-12-21'

const named = (date: string, taskName: string, options: SessionOptions = {}): SessionRecord => sessionOn(date, { taskName, ...options })

interface Page {
  readonly sessions: readonly SessionRecord[] | null
  readonly today?: string
  readonly back?: number
  readonly held?: SessionRecord | null
}

const halfOf = ({ sessions, today = TODAY, back = 0 }: Page): HistoryHalf | null => {
  const numbers = sessions === null ? null : historyNumbers(sessions, today)
  return numbers === null ? null : historyHalf(numbers, today, back)
}

/** What the list is made from, as the page has it. */
function from(page: Page, more: Partial<SessionDaysFrom> = {}): SessionDaysFrom {
  const { sessions, today = TODAY, held = null } = page
  const half = halfOf(page)
  const totals = sessions === null ? null : (historyNumbers(sessions, today)?.totals ?? null)
  return { sessions, held, today, tags: [AZ_104, WRITING], lastReadTags: [AZ_104, WRITING], locale: 'en-US', totals, place: half?.back ?? null, newest: half?.newest ?? null, ...more }
}

const first = (page: Page, more?: Partial<SessionDaysFrom>): SessionDays => sessionDays(null, from(page, more))
/** The first month as the page opens on these sessions. */
const opened = (sessions: readonly SessionRecord[], more: Omit<Page, 'sessions'> = {}): SessionDays => first({ sessions, ...more })

/** The list with every month loaded, and how many times it took. */
function toTheEnd(list: SessionDays): { readonly list: SessionDays; readonly steps: number } {
  let shown = list
  let steps = 0
  while (shown.older !== null) {
    const next = withNextMonth(shown)
    // Each step adds a day, so this ends.
    expect(next.days.length).toBeGreaterThan(shown.days.length)
    shown = next
    steps += 1
  }
  return { list: shown, steps }
}

const dates = (list: SessionDays): string[] => list.days.map((day) => day.date)
const headings = (list: SessionDays): string[] => list.days.map((day) => day.name)
const names = (list: SessionDays): string[][] => list.days.map((day) => day.rows.map((row) => row.name))
const plain = (text: string): string => text.replaceAll('\u202f', ' ')

describe('the machine time zone for this file', () => {
  it('is America/Toronto', () => {
    expect(new Date(2026, 11, 21).getTimezoneOffset()).toBe(300)
    expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(240)
  })
})

describe('the days (D1)', () => {
  it('D1: every session once, under its stored local date, the newest day first, however they are stored', () => {
    const sessions = [named('2026-12-19', 'b'), named('2026-12-21', 'd'), named('2026-12-18', 'a'), named('2026-12-20', 'c')]
    const list = opened(sessions)
    expect(dates(list)).toEqual(['2026-12-21', '2026-12-20', '2026-12-19', '2026-12-18'])
    expect(names(list)).toEqual([['d'], ['c'], ['b'], ['a']])
  })

  it('D1: in a day the newest start first', () => {
    const at = (time: string): SessionRecord => named('2026-12-19', time, { start: `2026-12-19T${time}:00.000Z` })
    expect(names(opened([at('16:00'), at('14:30'), at('18:15')]))).toEqual([['18:15', '16:00', '14:30']])
  })

  it('D1: by the real moment, not by the time it shows (travel)', () => {
    // 9:00 AM in Toronto, then the flight west, and 8:00 AM in Los Angeles two hours later.
    const toronto = named('2026-12-19', 'Before the flight', { start: '2026-12-19T14:00:00.000Z' })
    const west = named('2026-12-19', 'After it', { start: '2026-12-19T16:00:00.000Z', timeZone: 'America/Los_Angeles', utcOffsetMinutes: -480 })
    const [day] = opened([toronto, west]).days
    expect(day.rows.map((row) => [row.name, plain(row.start)])).toEqual([
      ['After it', '8:00 AM'],
      ['Before the flight', '9:00 AM'],
    ])
  })

  it('D1: one from 23:55 that ends at 00:20 is under the day it started (D-11)', () => {
    const late = named('2026-12-19', 'Late', { start: '2026-12-20T04:55:00.000Z' })
    expect(dates(opened([late]))).toEqual(['2026-12-19'])
  })

  it('D1: February 29, both ends of a year and the days the clocks change are days like any other', () => {
    const sessions = ['2028-03-01', '2028-02-29', '2028-02-28', '2028-01-01', '2027-12-31', '2027-11-07', '2027-03-14'].map((date) => named(date, date))
    const { list } = toTheEnd(opened(sessions, { today: '2028-03-01' }))
    expect(headings(list)).toEqual(['Today', 'Yesterday', 'Monday, February 28', 'Saturday, January 1', 'Friday, December 31, 2027', 'Sunday, November 7, 2027', 'Sunday, March 14, 2027'])
  })
})

describe('the headings (D2, D-181)', () => {
  it('D2: "Today", "Yesterday", then the weekday and the date', () => {
    expect(dayName('2026-12-21', TODAY)).toBe('Today')
    expect(dayName('2026-12-20', TODAY)).toBe('Yesterday')
    expect(dayName('2026-12-19', TODAY)).toBe('Saturday, December 19')
    expect(dayName('2026-01-01', TODAY)).toBe('Thursday, January 1')
  })

  it("D2: with the year when it isn't today's", () => {
    expect(dayName('2026-12-31', '2027-01-02')).toBe('Thursday, December 31, 2026')
    expect(dayName('2025-12-31', '2026-12-31')).toBe('Wednesday, December 31, 2025')
    expect(dayName('2027-01-01', '2026-12-31')).toBe('Friday, January 1, 2027')
  })

  it('D2: "Yesterday" across New Year too', () => {
    expect(dayName('2026-12-31', '2027-01-01')).toBe('Yesterday')
  })

  it('D2: never "Tomorrow"', () => {
    expect(dayName('2026-12-22', TODAY)).toBe('Tuesday, December 22')
  })

  it('D2: they change with the date, and the days stay', () => {
    const sessions = [named('2026-12-21', 'b'), named('2026-12-20', 'a')]
    const before = opened(sessions)
    const after = sessionDays(before, from({ sessions, today: '2026-12-22' }))
    expect(headings(before)).toEqual(['Today', 'Yesterday'])
    expect(headings(after)).toEqual(['Yesterday', 'Sunday, December 20'])
    expect(dates(after)).toEqual(dates(before))
    // The same rows (V6).
    expect(after.days.map((day) => day.rows[0])).toEqual(before.days.map((day) => day.rows[0]))
    after.days.forEach((day, index) => expect(day.rows[0]).toBe(before.days[index].rows[0]))
  })
})

describe('the totals (D3, D4, D5)', () => {
  it('D3: each day has its own, seen short and heard in words', () => {
    const list = opened([named('2026-12-21', 'a', { focusedSeconds: minutes(50) }), named('2026-12-20', 'b', { focusedSeconds: minutes(75) })])
    expect(list.days.map((day) => day.total)).toEqual([
      { text: '50m', spoken: '50 minutes' },
      { text: '1h 15m', spoken: '1 hour 15 minutes' },
    ])
  })

  it('D3: time that overlaps counts once (D-15), so it can be less than its rows added up', () => {
    const list = opened([
      named('2026-12-21', 'a', { start: '2026-12-21T15:00:00.000Z', focusedSeconds: minutes(50) }),
      named('2026-12-21', 'b', { start: '2026-12-21T15:20:00.000Z', focusedSeconds: minutes(50) }),
    ])
    expect(list.days[0].rows.map((row) => row.length)).toEqual(['50m', '50m'])
    expect(list.days[0].total?.text).toBe('1h 10m')
  })

  it('D3: seconds are added before rounding down', () => {
    const half = (start: string): SessionRecord => named('2026-12-21', start, { start: `2026-12-21T${start}:00.000Z`, focusedSeconds: minutes(15, 30) })
    expect(opened([half('15:00'), half('16:00')]).days[0].total?.text).toBe('31m')
  })

  it('D4: the wider column if any session ever was an hour or longer, whatever is loaded', () => {
    const short = named('2026-12-21', 'a', { focusedSeconds: minutes(59, 59) })
    expect(opened([short]).hasHours).toBe(false)
    const list = opened([short, named('2025-01-01', 'old', { focusedSeconds: minutes(60) })])
    expect(dates(list)).toEqual(['2026-12-21'])
    expect(list.hasHours).toBe(true)
    expect(withNextMonth(list).hasHours).toBe(true)
  })

  it("D4: also in an earlier half year's list that leaves the long one out, and while the sessions can't be read", () => {
    const sessions = [named('2026-12-21', 'long', { focusedSeconds: minutes(90) }), named('2026-03-01', 'short')]
    const list = opened(sessions, { back: 1 })
    expect(names(list)).toEqual([['short']])
    expect(list.hasHours).toBe(true)
    const unread = sessionDays(list, from({ sessions: null, held: sessions[1] }))
    expect(names(unread)).toEqual([['short']])
    expect(unread.hasHours).toBe(true)
  })

  it("D5: the row you're typing in stays with its day, which has no total then, never \"0m\"", () => {
    const held = named('2026-12-19', 'Mine')
    const others = [named('2026-12-20', 'b'), named('2026-12-18', 'a')]
    const before = opened([...others, held])
    // Deleted in another tab.
    const after = sessionDays(before, from({ sessions: others, held }))
    expect(headings(after)).toEqual(['Yesterday', 'Saturday, December 19', 'Friday, December 18'])
    expect(after.days[1].rows).toHaveLength(1)
    expect(after.days[1].rows[0]).toBe(before.days[1].rows[0])
    expect(after.days[1].total).toBeNull()
    // Then you leave the field.
    expect(headings(sessionDays(after, from({ sessions: others })))).toEqual(['Yesterday', 'Friday, December 18'])
  })

  it('D5: with others left that day it has their total', () => {
    const held = named('2026-12-19', 'Mine', { start: '2026-12-19T15:00:00.000Z' })
    const other = named('2026-12-19', 'Other', { start: '2026-12-19T17:00:00.000Z', focusedSeconds: minutes(20) })
    const [day] = sessionDays(opened([held, other]), from({ sessions: [other], held })).days
    expect(day.rows.map((row) => row.name)).toEqual(['Other', 'Mine'])
    expect(day.total?.text).toBe('20m')
  })

  it("D5, V1: it stays when the sessions can't be read, and when it was the only session ever", () => {
    const held = named('2026-12-19', 'Mine')
    const list = opened([held, named('2026-12-20', 'b')])
    for (const sessions of [null, []]) {
      const after = sessionDays(list, from({ sessions, held }))
      expect(headings(after)).toEqual(['Saturday, December 19'])
      expect(after.days[0].total).toBeNull()
      expect(sessionDays(after, from({ sessions })).days).toEqual([])
    }
  })

  it('D5: a held row that is still there is there once', () => {
    const held = named('2026-12-19', 'Mine')
    expect(names(sessionDays(opened([held]), from({ sessions: [held], held })))).toEqual([['Mine']])
  })
})

describe('a row that says the same is the same object (D6, P1)', () => {
  const sessions = [
    named('2026-12-21', 'c', { tagId: WRITING.id }),
    named('2026-12-20', 'b', { note: 'A note', start: '2026-12-20T15:00:00.000Z' }),
    named('2026-12-20', 'a', { start: '2026-12-20T13:00:00.000Z', tagId: READING_DELETED.id }),
  ]
  const list = opened(sessions)

  it('D6: also after all sessions were read again: every session is a new object then', () => {
    const again = sessions.map((session) => ({ ...session }))
    const after = sessionDays(list, from({ sessions: again }))
    expect(after).not.toBe(list)
    expect(after.days).toHaveLength(2)
    after.days.forEach((day, index) => expect(day).toBe(list.days[index]))
  })

  it('D6: a change makes one row new, and the other rows and days stay', () => {
    const changed = sessions.map((session) => (session.taskName === 'a' ? { ...session, note: 'New' } : session))
    const after = sessionDays(list, from({ sessions: changed }))
    expect(after.days[0]).toBe(list.days[0])
    expect(after.days[1]).not.toBe(list.days[1])
    expect(after.days[1].rows[0]).toBe(list.days[1].rows[0])
    expect(after.days[1].rows[1]).toMatchObject({ name: 'a', note: 'New' })
  })

  it('D6: a tag that gets a new name changes only the rows with it', () => {
    const renamed = [AZ_104, { ...WRITING, name: 'Essays' }]
    const after = sessionDays(list, from({ sessions }, { tags: renamed, lastReadTags: renamed }))
    expect(after.days[0].rows[0].tag).toBe('Essays')
    expect(after.days[1]).toBe(list.days[1])
  })

  it('D6: the next month leaves the days before it as they are', () => {
    const long = opened([...sessions, named('2026-10-01', 'old')])
    const after = withNextMonth(long)
    expect(after.days).toHaveLength(3)
    expect(after.days[0]).toBe(long.days[0])
    expect(after.days[1]).toBe(long.days[1])
  })

  it('the same list when nothing changed, so a tick of the clock costs nothing', () => {
    expect(sessionDays(list, { ...list.from })).toBe(list)
  })
})

describe('a month at a time (M1, M2, M3)', () => {
  /** One session a day, `count` days back from today. */
  const daily = (count: number): SessionRecord[] => Array.from({ length: count }, (_, index) => named(addDays(TODAY, -index), `${index}`))

  it('M1: 30 days, the newest one included', () => {
    const list = opened(daily(100))
    expect(list.days).toHaveLength(30)
    expect(dates(list)[29]).toBe('2026-11-22')
    expect(list.older).toBe('2026-11-21')
    const second = withNextMonth(list)
    expect(second.days).toHaveLength(60)
    expect(dates(second)[59]).toBe('2026-10-23')
  })

  it('M1: the next month counts from the newest day not shown yet, so a gap of any length is skipped', () => {
    const sessions = [named(TODAY, 'now'), named('2026-07-10', 'July'), named('2026-06-11', '29 days before'), named('2026-06-10', '30 days before'), named('2024-02-29', 'long ago')]
    const list = opened(sessions)
    expect(names(list)).toEqual([['now']])
    const second = withNextMonth(list)
    expect(names(second)).toEqual([['now'], ['July'], ['29 days before']])
    const third = withNextMonth(second)
    expect(names(third).slice(3)).toEqual([['30 days before']])
    expect(names(withNextMonth(third)).slice(4)).toEqual([['long ago']])
  })

  it('M2: a session that joins never pushes another one out', () => {
    const sessions = daily(100)
    const list = opened(sessions)
    const joined = Array.from({ length: 40 }, (_, index) => named(TODAY, `new ${index}`, { start: `2026-12-21T16:${String(index).padStart(2, '0')}:00.000Z` }))
    const after = sessionDays(list, from({ sessions: [...sessions, ...joined] }))
    expect(dates(after)).toEqual(dates(list))
    expect(after.days[0].rows).toHaveLength(41)
    // On a new day too: the last one shown stays the last.
    const tomorrow = sessionDays(after, from({ sessions: [...sessions, named('2026-12-22', 'next')], today: '2026-12-22' }))
    expect(tomorrow.days).toHaveLength(31)
    expect(dates(tomorrow)[30]).toBe('2026-11-22')
  })

  it('M2: one that goes brings no other in, and it comes back in its place', () => {
    const sessions = daily(100)
    const list = opened(sessions)
    const gone = sessionDays(list, from({ sessions: sessions.filter((_, index) => index !== 29) }))
    expect(gone.days).toHaveLength(29)
    expect(gone.older).toBe('2026-11-21')
    expect(dates(sessionDays(gone, from({ sessions })))).toEqual(dates(list))
  })

  it('M2: when every session it shows has gone, it starts with the newest one left', () => {
    const list = opened([named(TODAY, 'now'), named('2026-07-10', 'July')])
    expect(names(sessionDays(list, from({ sessions: [named('2026-07-10', 'July')] })))).toEqual([['July']])
  })

  it("M2, V4: what has loaded is there again after a read that failed", () => {
    const sessions = daily(100)
    const list = withNextMonth(opened(sessions))
    const failed = sessionDays(list, from({ sessions: null }))
    expect(failed.days).toEqual([])
    expect(sessionDays(failed, from({ sessions })).days).toHaveLength(60)
  })

  it('M3: it goes on to the first session ever, and then stops', () => {
    const { list, steps } = toTheEnd(opened(daily(100)))
    expect(steps).toBe(3)
    expect(list.days).toHaveLength(100)
    expect(list.older).toBeNull()
    expect(withNextMonth(list)).toBe(list)
  })

  it('V3: the next month comes when focus is in one of the last ten rows', () => {
    const rows = opened(daily(30)).days.flatMap((day) => day.rows)
    expect(isNearEnd(rows, rows[19].id)).toBe(false)
    expect(isNearEnd(rows, rows[20].id)).toBe(true)
    expect(isNearEnd(rows, rows[29].id)).toBe(true)
    expect(isNearEnd(rows, null)).toBe(false)
    expect(isNearEnd(rows, 'elsewhere')).toBe(false)
  })
})

describe('the half year (H1, H2, H3)', () => {
  it('H1: the latest starts with the newest day there is, one dated after today included', () => {
    expect(headings(opened([named(TODAY, 'now'), named('2026-12-22', 'ahead')]))).toEqual(['Tuesday, December 22', 'Today'])
    expect(headings(opened([named('2026-12-02', 'then')]))).toEqual(['Wednesday, December 2'])
  })

  it("H1: an earlier one starts with its last day, or the next older day that has a session", () => {
    // On December 21, 2026 one step back ends on Saturday, June 27.
    const sessions = [named(TODAY, 'now'), named('2026-06-28', 'the day after'), named('2026-06-27', 'its last day'), named('2026-06-02', 'June')]
    expect(names(opened(sessions, { back: 1 }))).toEqual([['its last day'], ['June']])
    expect(names(opened(sessions.filter((session) => session.localDate !== '2026-06-27'), { back: 1 }))).toEqual([['June']])
  })

  it("H1: it goes on past that half year's start, to the first session ever", () => {
    const sessions = [named(TODAY, 'now'), named('2026-06-01', 'June'), named('2025-12-28', 'its first day'), named('2025-12-27', 'the day before it'), named('2024-05-05', 'the first ever')]
    expect(names(toTheEnd(opened(sessions, { back: 1 })).list)).toEqual([['June'], ['its first day'], ['the day before it'], ['the first ever']])
    expect(names(toTheEnd(opened(sessions)).list)).toHaveLength(5)
  })

  it('H2: under a half year with no sessions it starts with the next older session', () => {
    const sessions = [named(TODAY, 'now'), named('2024-05-05', 'long ago')]
    for (const back of [1, 2, 3, 4]) {
      expect(names(opened(sessions, { back }))).toEqual([['long ago']])
    }
  })

  it('H3: at the start of a Sunday an earlier half year moves on by a week, and so does the start of its list; nothing else changes', () => {
    const sessions = [named('2026-12-20', 'now'), named('2026-07-04', 'the week after'), ...Array.from({ length: 60 }, (_, index) => named(addDays('2026-06-27', -index), `${index}`))]
    const before = opened(sessions, { today: '2026-12-26', back: 1 })
    expect(dates(before)[0]).toBe('2026-06-27')
    expect(before.days).toHaveLength(30)
    const after = sessionDays(before, from({ sessions, today: '2026-12-27', back: 1 }))
    expect(dates(after)).toEqual(['2026-07-04', ...dates(before)])
    after.days.slice(1).forEach((day, index) => expect(day).toBe(before.days[index]))
  })

  it('another half year starts over with one month, also when the page moves there by itself', () => {
    const recent = Array.from({ length: 100 }, (_, index) => named(addDays(TODAY, -index), `${index}`))
    const old = named('2026-03-01', 'the only one that far back')
    const earlier = opened([...recent, old], { back: 1 })
    expect(names(earlier)).toEqual([['the only one that far back']])
    // It is deleted: the page shows the latest half year.
    const later = sessionDays(earlier, from({ sessions: recent, back: 1 }))
    expect(dates(later)[0]).toBe(TODAY)
    expect(later.days).toHaveLength(30)
    // And Undo.
    expect(names(sessionDays(later, from({ sessions: [...recent, old], back: 1 })))).toEqual([['the only one that far back']])
  })
})

describe('a session dated after today (D-181)', () => {
  it('today is Monday, and it is dated Tuesday: above Today, with its date as the heading and its own total', () => {
    const list = opened([named(TODAY, 'now', { focusedSeconds: minutes(50) }), named('2026-12-22', 'ahead', { focusedSeconds: minutes(20) })])
    expect(list.days.map((day) => [day.name, day.total?.text])).toEqual([
      ['Tuesday, December 22', '20m'],
      ['Today', '50m'],
    ])
  })

  it('today is Saturday or Friday, and it is dated Sunday: in the list, also when Sunday comes', () => {
    for (const today of ['2026-12-25', '2026-12-26']) {
      const sessions = [named('2026-12-27', 'ahead')]
      const list = opened(sessions, { today })
      expect(headings(list)).toEqual(['Sunday, December 27'])
      expect(headings(sessionDays(list, from({ sessions, today: '2026-12-27' })))).toEqual(['Today'])
    }
  })

  it('three weeks ahead: in the list, where it can be deleted, on top', () => {
    const sessions = [named(TODAY, 'now'), named('2027-01-11', 'ahead')]
    expect(headings(opened(sessions))).toEqual(['Monday, January 11, 2027', 'Today'])
    expect(headings(sessionDays(opened(sessions), from({ sessions: sessions.slice(0, 1) })))).toEqual(['Today'])
  })

  it('further ahead than a month: today and the rest come with the next one', () => {
    const list = opened([named(TODAY, 'now'), named('2027-06-01', 'far ahead')])
    expect(names(list)).toEqual([['far ahead']])
    expect(names(withNextMonth(list))).toEqual([['far ahead'], ['now']])
  })

  it('December 31, and it is dated January 1: "Friday, January 1, 2027", and "Today" at midnight, the same day and row', () => {
    const sessions = [named('2026-12-31', 'now'), named('2027-01-01', 'ahead')]
    const before = opened(sessions, { today: '2026-12-31' })
    expect(headings(before)).toEqual(['Friday, January 1, 2027', 'Today'])
    const after = sessionDays(before, from({ sessions, today: '2027-01-01' }))
    expect(headings(after)).toEqual(['Today', 'Yesterday'])
    expect(after.days[0].rows[0]).toBe(before.days[0].rows[0])
  })

  it("an earlier half year's list leaves it out", () => {
    const sessions = [named('2026-12-22', 'ahead'), named(TODAY, 'now'), named('2026-03-01', 'March')]
    expect(names(toTheEnd(opened(sessions, { back: 1 })).list)).toEqual([['March']])
  })
})
