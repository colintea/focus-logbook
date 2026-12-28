import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { AZ_104, READING_DELETED, tagId, WRITING } from '../testing/tags.ts'
import type { SessionRecord } from '../timer/session.ts'
import { historyNumbers } from './history.ts'
import { timerNumbers } from './timerNumbers.ts'
import { todayTotalSeconds } from './today.ts'

// Slice 16 (D-137). The numbers must never read the machine's time zone
// (D-127), so this file runs under America/Toronto, where new Date(date) is
// the evening before and the DST changes would show. The first test proves
// the zone took effect.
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

describe('the machine time zone for this file', () => {
  it('is America/Toronto: UTC-4 in July, UTC-5 in January', () => {
    expect(new Date(Date.UTC(2026, 6, 1, 12)).getTimezoneOffset()).toBe(240)
    expect(new Date(Date.UTC(2026, 0, 1, 12)).getTimezoneOffset()).toBe(300)
  })
})

/** Wednesday, December 16, 2026: its week runs from Sunday the 13th to Saturday the 19th. */
const WEDNESDAY = '2026-12-16'

/** History's numbers of the same sessions. */
function historyOn(sessions: readonly SessionRecord[], today: string) {
  const numbers = historyNumbers(sessions, today)
  if (numbers === null) {
    throw new Error('Expected a session.')
  }
  return numbers
}

describe('the streak (spec 4; D-12, D-127, D-137)', () => {
  const two = [sessionOn('2026-12-14'), sessionOn('2026-12-15')]

  it('is going with a session dated today, today counted', () => {
    expect(timerNumbers([...two, sessionOn(WEDNESDAY)], WEDNESDAY).streak).toEqual({ days: 3, state: 'going' })
  })

  it('is at risk only when the last streak day is yesterday', () => {
    expect(timerNumbers(two, '2026-12-15').streak).toEqual({ days: 2, state: 'going' })
    expect(timerNumbers(two, WEDNESDAY).streak).toEqual({ days: 2, state: 'at_risk' })
    expect(timerNumbers(two, '2026-12-17').streak).toEqual({ days: 0, state: 'none' })
  })

  it('with no sessions, every number is zero', () => {
    expect(timerNumbers([], WEDNESDAY)).toEqual({ todaySeconds: 0, streak: { days: 0, state: 'none' } })
  })

  it('a session started at 23:50 yesterday and saved at 00:20 leaves today without a streak day: at risk, and Today is 0 (D-11)', () => {
    // 23:50 on December 15 in Toronto is 04:50 UTC on the 16th, so it ends on today's date.
    const lateNight = sessionOn('2026-12-15', { start: '2026-12-16T04:50:00.000Z', focusedSeconds: minutes(30) })
    expect(lateNight.endedAt).toBe('2026-12-16T05:20:00.000Z')

    expect(timerNumbers([sessionOn('2026-12-14'), lateNight], WEDNESDAY)).toEqual({
      todaySeconds: 0,
      streak: { days: 2, state: 'at_risk' },
    })
  })
})

describe('all tags, always (D-125, D-137)', () => {
  it("sessions with a deleted tag, an unknown one or no tag make streak days", () => {
    const sessions = [
      sessionOn('2026-12-13', { tagId: READING_DELETED.id }),
      sessionOn('2026-12-14', { tagId: tagId(99) }),
      sessionOn('2026-12-15', { tagId: null }),
      sessionOn(WEDNESDAY, { tagId: AZ_104.id }),
    ]

    expect(timerNumbers(sessions, WEDNESDAY)).toMatchObject({ streak: { days: 4, state: 'going' } })
  })
})

describe('agreement with History (D-135, D-137)', () => {
  const weeks: readonly SessionRecord[] = [
    sessionOn('2026-11-24', { focusedSeconds: minutes(50) }),
    sessionOn('2026-12-01', { focusedSeconds: minutes(25), tagId: AZ_104.id }),
    sessionOn('2026-12-12', { focusedSeconds: minutes(75) }),
    sessionOn('2026-12-13', { focusedSeconds: minutes(95), tagId: READING_DELETED.id }),
    sessionOn('2026-12-14', { focusedSeconds: minutes(15, 30), tagId: WRITING.id }),
    // An overlap: 15:00–15:50 and 15:30–16:20 UTC.
    sessionOn('2026-12-15', { start: '2026-12-15T15:00:00.000Z', focusedSeconds: minutes(50) }),
    sessionOn('2026-12-15', { start: '2026-12-15T15:30:00.000Z', focusedSeconds: minutes(50), tagId: tagId(99) }),
  ]
  const twoAhead = sessionOn('2026-12-18', { focusedSeconds: minutes(20) })
  const threeAhead = sessionOn('2026-12-19', { focusedSeconds: minutes(35) })

  it.each([
    // Dated 2 days ahead, it counts as today for the streak; 3 days ahead, it doesn't (D-127).
    ['with days 2 and 3 days ahead', [...weeks, twoAhead, threeAhead], WEDNESDAY, { days: 5, state: 'going' }],
    ['with only the day 3 days ahead', [...weeks, threeAhead], WEDNESDAY, { days: 4, state: 'at_risk' }],
    // The 13th and 14th are 1 and 2 days ahead, so they count as today; the 11th is missing.
    ['on the Saturday before', weeks, '2026-12-12', { days: 1, state: 'going' }],
    ['long after', weeks, '2027-02-01', { days: 0, state: 'none' }],
  ] as const)('the streak equals its streak: %s', (_, sessions, today, streak) => {
    const numbers = timerNumbers(sessions, today)
    const history = historyOn(sessions, today)

    expect(numbers).toMatchObject({ streak })
    expect(history.streak).toEqual(numbers.streak)
  })

  it('Today keeps its own rule (D-82): overlap counted once in the time', () => {
    expect(timerNumbers(weeks, '2026-12-15')).toMatchObject({ todaySeconds: minutes(80) })
    expect(todayTotalSeconds(weeks, '2026-12-15')).toBe(minutes(80))
  })
})
