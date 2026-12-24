import { describe, expect, it } from 'vitest'
import { sessionOn, type SessionOptions } from '../testing/sessions.ts'
import { AZ_104, READING_DELETED, tagRecord, WRITING } from '../testing/tags.ts'
import type { SessionRecord } from '../timer/session.ts'
import { type FinishedFrom, type FinishedList, finishedList, type FinishedRow, rowDropped } from './finished.ts'
import { usableSessions } from './sessions.ts'
import { formatTotal, todayTotalSeconds } from './today.ts'

// Slice R3b (D-175): the Finished list on Today. The numbers in the names (L1
// to L8) are the checks in the slice's plan.

const TODAY = '2026-12-08'

/** A session named `taskName`, started at `utc` on December 8, 2026 (UTC), dated today unless `localDate` says otherwise. */
const at = (taskName: string, utc: string, options: SessionOptions & { readonly localDate?: string } = {}): SessionRecord =>
  sessionOn(options.localDate ?? TODAY, { start: `2026-12-08T${utc}:00.000Z`, taskName, ...options })

/** What the list is made from, with both tags in use and read, written the American way. */
const from = (sessions: readonly SessionRecord[], more: Partial<FinishedFrom> = {}): FinishedFrom => ({
  sessions,
  today: TODAY,
  tags: [AZ_104, WRITING],
  lastReadTags: [AZ_104, WRITING],
  locale: 'en-US',
  ...more,
})

/** The list as the page has it when it opens. */
function firstList(sessions: readonly SessionRecord[], more?: Partial<FinishedFrom>): FinishedList {
  const list = finishedList(null, from(sessions, more))
  if (list === null) {
    throw new Error('No list.')
  }
  return list
}

/** The one row of a list of this session. */
const rowOf = (session: SessionRecord, more?: Partial<FinishedFrom>): FinishedRow => firstList([session], more).rows[0]
const names = (list: FinishedList | null): readonly string[] | undefined => list?.rows.map((row) => row.name)
/** The names of the rows that have just joined. */
const joined = (list: FinishedList | null): readonly string[] | undefined => list?.rows.filter((row) => list.joined.has(row.id)).map((row) => row.name)
/** Some locales put a narrow no-break space (U+202F) before PM; which ones depends on the browser's version. */
const plain = (text: string): string => text.replaceAll('\u202f', ' ')

describe('which sessions are in it (L1)', () => {
  it('those with today’s stored local date: not yesterday’s, not tomorrow’s', () => {
    const sessions = [
      at('Yesterday', '14:00', { localDate: '2026-12-07' }),
      at('Today', '14:00'),
      // Saved before flying west.
      at('Tomorrow', '14:00', { localDate: '2026-12-09' }),
    ]
    expect(names(firstList(sessions))).toEqual(['Today'])
    expect(names(firstList(sessions, { today: '2026-12-07' }))).toEqual(['Yesterday'])
    expect(names(firstList(sessions, { today: '2026-12-09' }))).toEqual(['Tomorrow'])
    expect(names(firstList(sessions, { today: '2026-12-10' }))).toEqual([])
  })

  it('one from 23:55 that ends at 00:20 belongs to the day it started (D-11)', () => {
    // 23:55 in Toronto is 04:55 UTC the next day.
    const late = sessionOn('2026-12-07', { start: '2026-12-08T04:55:00.000Z', taskName: 'Late' })
    expect(late.endedAt).toBe('2026-12-08T05:20:00.000Z')
    expect(names(firstList([late], { today: '2026-12-07' }))).toEqual(['Late'])
    expect(names(firstList([late], { today: '2026-12-08' }))).toEqual([])
  })

  it('tells the same story as today’s total: a deleted session and one that fails its checks are in neither', () => {
    const good = at('Good', '14:00', { focusedSeconds: 25 * 60 })
    const deleted = at('Deleted', '15:00', { deleted: true })
    const broken = { ...at('Broken', '16:00'), focusedSeconds: 1 }
    const { sessions } = usableSessions([good, deleted, broken])
    const list = firstList(sessions)
    expect(names(list)).toEqual(['Good'])
    expect(list.rows[0].length).toBe(formatTotal(todayTotalSeconds(sessions, TODAY)))
  })
})

describe('their order (L2)', () => {
  it('the newest start first, however they are stored', () => {
    const [a, b, c] = [at('9:00', '14:00'), at('10:00', '15:00'), at('11:00', '16:00')]
    for (const stored of [[a, b, c], [c, b, a], [b, a, c]]) {
      expect(names(firstList(stored))).toEqual(['11:00', '10:00', '9:00'])
    }
  })

  it('by the real moment, not the clock on the wall: 9:05 in Tokyo is before 8:00 in Toronto on the same date', () => {
    const tokyo = at('Tokyo', '00:05', { timeZone: 'Asia/Tokyo', utcOffsetMinutes: 540 })
    const toronto = at('Toronto', '13:00')
    const list = firstList([tokyo, toronto])
    expect(names(list)).toEqual(['Toronto', 'Tokyo'])
    expect(list.rows.map((row) => plain(row.start))).toEqual(['8:00 AM', '9:05 AM'])
  })

  it('leaves the sessions it was given as they are', () => {
    const sessions = Object.freeze([at('9:00', '14:00'), at('10:00', '15:00')])
    expect(names(firstList(sessions))).toEqual(['10:00', '9:00'])
  })
})

describe('what a row says', () => {
  it('the task’s name, or "Focus" without one (L3)', () => {
    expect(rowOf(at('Choose the tag colors', '14:00')).name).toBe('Choose the tag colors')
    expect(rowOf(at('', '14:00'))).toMatchObject({ name: 'Focus', hasName: false })
    expect(rowOf(at('Focus', '14:00'))).toMatchObject({ name: 'Focus', hasName: true })
  })

  describe('its tag (L4)', () => {
    const tagged = at('Read chapter 4', '14:00', { tagId: AZ_104.id })

    it('by its name now, also after a rename', () => {
      expect(rowOf(tagged).tag).toBe('AZ-104 study')
      expect(rowOf(tagged, { tags: [{ ...AZ_104, name: 'Azure' }] }).tag).toBe('Azure')
    })

    it('none without one', () => {
      expect(rowOf(at('Read chapter 4', '14:00')).tag).toBeNull()
      expect(rowOf(at('Read chapter 4', '14:00'), { tags: null, lastReadTags: null }).tag).toBeNull()
    })

    it('none once it was deleted: never "Tag"', () => {
      expect(rowOf(tagged, { tags: [WRITING] }).tag).toBeNull()
      expect(rowOf(at('Read', '14:00', { tagId: READING_DELETED.id }), { tags: [AZ_104, READING_DELETED] }).tag).toBeNull()
    })

    it('while the tags can’t be read: the name last read, or "Tag" if it never was', () => {
      expect(rowOf(tagged, { tags: null }).tag).toBe('AZ-104 study')
      expect(rowOf(tagged, { tags: null, lastReadTags: null }).tag).toBe('Tag')
    })
  })

  describe('when it started, in its own time zone (L5)', () => {
    /** 13:40 in Toronto. */
    const afternoon = at('Afternoon', '18:40')

    it.each([
      ['en-US', '1:40 PM'],
      ['en-CA', '1:40 p.m.'],
      ['de-DE', '13:40'],
    ])('as %s writes it: %s', (locale, words) => {
      expect(plain(rowOf(afternoon, { locale }).start)).toBe(words)
    })

    it('on both sides of a date: 23:30 on Monday in Tokyo and 00:30 on Tuesday in Auckland', () => {
      const tokyo = sessionOn('2026-12-07', { start: '2026-12-07T14:30:00.000Z', timeZone: 'Asia/Tokyo', utcOffsetMinutes: 540 })
      const auckland = sessionOn('2026-12-08', { start: '2026-12-07T11:30:00.000Z', timeZone: 'Pacific/Auckland', utcOffsetMinutes: 780 })
      expect(plain(rowOf(tokyo, { today: '2026-12-07' }).start)).toBe('11:30 PM')
      expect(plain(rowOf(auckland).start)).toBe('12:30 AM')
    })
  })

  it.each([
    [15, '15m', '15 minutes'],
    [59, '59m', '59 minutes'],
    [60, '1h', '1 hour'],
    [90, '1h 30m', '1 hour 30 minutes'],
    [180, '3h', '3 hours'],
  ])('how long it took, written as every total: %i minutes is "%s" (L6)', (count, length, spoken) => {
    const row = rowOf(at('Focus', '14:00', { focusedSeconds: count * 60 }))
    expect(row.length).toBe(length)
    expect(row.spoken.endsWith(`, ${spoken}`)).toBe(true)
  })

  it('18 minutes and 59 seconds is 18m: the time really focused, rounded down', () => {
    expect(rowOf(at('Focus', '14:00', { focusedSeconds: 18 * 60 + 59 })).length).toBe('18m')
  })

  it('screen readers hear the name, the tag, the start and the length in words (S6)', () => {
    const app = tagRecord(9, 'Wellspent app')
    const session = at('Choose the tag colors', '18:10', { tagId: app.id })
    expect(plain(rowOf(session, { tags: [app] }).spoken)).toBe('Choose the tag colors, Wellspent app, 1:10 PM, 25 minutes')
    expect(plain(rowOf(at('', '18:10')).spoken)).toBe('Focus, 1:10 PM, 25 minutes')
  })
})

describe('the column for the lengths (S4)', () => {
  it('is wider in a list with a session of an hour or more, and in no other', () => {
    const short = at('Short', '14:00', { focusedSeconds: 59 * 60 + 59 })
    const hour = at('Hour', '16:00', { focusedSeconds: 60 * 60 })
    expect(firstList([short]).hasHours).toBe(false)
    expect(firstList([short, hour]).hasHours).toBe(true)
    // Yesterday's long one is not in the list.
    expect(firstList([short, { ...hour, localDate: '2026-12-07' }]).hasHours).toBe(false)
  })
})

describe('when it is worked out (L7)', () => {
  const session = at('Read', '14:00', { tagId: AZ_104.id })
  const first = from([session])
  const list = finishedList(null, first)

  it('not at a tick: the same sessions, tags and date give the very same list', () => {
    expect(finishedList(list, { ...first })).toBe(list)
  })

  it('when the sessions, the tags or the date change', () => {
    expect(finishedList(list, { ...first, sessions: [session, at('More', '15:00')] })?.rows).toHaveLength(2)
    expect(finishedList(list, { ...first, tags: [{ ...AZ_104, name: 'Azure' }] })?.rows[0].tag).toBe('Azure')
    expect(finishedList(list, { ...first, tags: null, lastReadTags: null })?.rows[0].tag).toBe('Tag')
    expect(finishedList(list, { ...first, today: '2026-12-09' })?.rows).toEqual([])
  })

  it('there is none while the sessions can’t be read', () => {
    expect(finishedList(null, null)).toBeNull()
    expect(finishedList(list, null)).toBeNull()
  })
})

describe('which rows have just joined (L8)', () => {
  const [a, b, c] = [at('A', '14:00'), at('B', '15:00'), at('C', '16:00')]
  /** The list after each of these reads of the sessions, in turn, from the page opening. */
  const reads = (...lists: readonly (readonly SessionRecord[] | null)[]): FinishedList | null =>
    lists.reduce<FinishedList | null>((last, sessions) => finishedList(last, sessions === null ? null : from(sessions)), null)

  it('none when the page opens', () => {
    expect(joined(reads([a, b]))).toEqual([])
  })

  it('the first of the day, then the next one alone', () => {
    expect(joined(reads([], [a]))).toEqual(['A'])
    expect(joined(reads([], [a], [a, b]))).toEqual(['B'])
  })

  it('one that lands in the middle, and two that come at once', () => {
    const middle = reads([a, c], [a, b, c])
    expect(names(middle)).toEqual(['C', 'B', 'A'])
    expect(joined(middle)).toEqual(['B'])
    expect(joined(reads([a], [a, b, c]))).toEqual(['C', 'B'])
  })

  it('a second read of the same sessions leaves it joined, and so does a tag that changes', () => {
    const once = reads([a], [a, b])
    expect(joined(finishedList(once, from([a, b])))).toEqual(['B'])
    expect(joined(finishedList(once, from([a, b], { tags: [AZ_104] })))).toEqual(['B'])
    // A read without another one doesn't either.
    expect(joined(finishedList(once, from([b])))).toEqual(['B'])
  })

  it('none on a new date', () => {
    const today = reads([a], [a, b])
    const early = { ...c, localDate: '2026-12-09' }
    expect(joined(finishedList(today, from([a, b, early], { today: '2026-12-09' })))).toEqual([])
  })

  it('none when the sessions can’t be read and then can', () => {
    expect(joined(reads([a], null, [a, b]))).toEqual([])
  })

  it('not any more once it has dropped in; the others still have', () => {
    const two = reads([a], [a, b, c])
    if (two === null) {
      throw new Error('No list.')
    }
    const one = rowDropped(two, c.id)
    expect(joined(one)).toEqual(['B'])
    expect(one.rows).toBe(two.rows)
    expect(rowDropped(one, c.id)).toBe(one)
    // Nothing to work out again after it.
    expect(finishedList(one, { ...one.from })).toBe(one)
    expect(joined(finishedList(rowDropped(one, b.id), from([a, b, c])))).toEqual([])
  })

  it('not one that was changed since it was saved: it comes back with Undo, or another tab renamed it (R1, D-179)', () => {
    const back = { ...b, changedAt: '2026-12-08T17:00:00.000Z' }
    expect(joined(reads([a], [a, back]))).toEqual([])
    expect(names(reads([a], [a, back]))).toEqual(['B', 'A'])
    // Next to it, a new one still drops in.
    expect(joined(reads([a], [a, back, c]))).toEqual(['C'])
    // Changed after it dropped in, it isn't new.
    expect(joined(reads([a, b], [a, back]))).toEqual([])
  })
})

describe('a row with a note (O2, O3)', () => {
  it('says so at the end, once, and has the note; one of only spaces is none', () => {
    const row = rowOf(at('Read', '18:10', { note: 'Pages 3 to 9' }))
    expect(plain(row.spoken)).toBe('Read, 1:10 PM, 25 minutes, has a note')
    expect(row.note).toBe('Pages 3 to 9')
    expect(plain(rowOf(at('Read', '18:10', { note: ' \n' })).spoken)).toBe('Read, 1:10 PM, 25 minutes')
  })
})

describe('the row you are typing in (F4)', () => {
  const [a, b] = [at('A', '14:00'), at('B', '15:00')]

  it('stays in the list at midnight, alone', () => {
    const list = finishedList(finishedList(null, from([a, b], { held: a })), from([a, b], { held: a, today: '2026-12-09' }))
    expect(names(list)).toEqual(['A'])
    expect(joined(list)).toEqual([])
    // You left it.
    expect(names(finishedList(list, from([a, b], { today: '2026-12-09' })))).toEqual([])
  })

  it('stays where it was after a delete in another tab', () => {
    const c = at('C', '16:00')
    const list = finishedList(finishedList(null, from([a, b, c], { held: b })), from([a, c], { held: b }))
    expect(names(list)).toEqual(['C', 'B', 'A'])
  })

  it('stays alone while the sessions can’t be read, and nothing drops in once they can', () => {
    const before = finishedList(null, from([a, b], { held: b }))
    const alone = finishedList(before, { ...from([]), sessions: null, held: b })
    expect(names(alone)).toEqual(['B'])
    expect(finishedList(before, { ...from([]), sessions: null })).toBeNull()
    expect(joined(finishedList(alone, from([a, b], { held: b })))).toEqual([])
  })

  it('is there once, as it is saved by now', () => {
    const list = finishedList(null, from([{ ...a, taskName: 'Renamed' }, b], { held: a }))
    expect(names(list)).toEqual(['B', 'Renamed'])
  })
})
