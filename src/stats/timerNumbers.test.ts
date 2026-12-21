import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { AZ_104, READING_DELETED, tagId, WRITING } from '../testing/tags.ts'
import type { SessionRecord } from '../timer/session.ts'
import { periodTotals } from './dayTotals.ts'
import { ALL_TAGS } from './filter.ts'
import { statsPageView } from './statsPage.ts'
import type { CurrentStreak } from './streaks.ts'
import { TIMER_STREAK_WORDS, timerNumbers, timerStreakView } from './timerNumbers.ts'
import { formatTotal, spokenTotal, todaySessionCount, todayTotalSeconds } from './today.ts'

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

/** The Stats page's view of the same sessions on All tags. */
function statsOn(sessions: readonly SessionRecord[], today: string) {
  const view = statsPageView({ sessions, today, filter: ALL_TAGS, tags: [AZ_104, WRITING], lastReadTags: [AZ_104, WRITING] })
  if (view.state === 'unreadable') {
    throw new Error('Expected the sessions to be readable.')
  }
  return view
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
    expect(timerNumbers([], WEDNESDAY)).toEqual({ todaySeconds: 0, todaySessions: 0, weekSeconds: 0, streak: { days: 0, state: 'none' } })
  })

  it('a session started at 23:50 yesterday and saved at 00:20 leaves today without a streak day: at risk, and Today is 0 (D-11)', () => {
    // 23:50 on December 15 in Toronto is 04:50 UTC on the 16th, so it ends on today's date.
    const lateNight = sessionOn('2026-12-15', { start: '2026-12-16T04:50:00.000Z', focusedSeconds: minutes(30) })
    expect(lateNight.endedAt).toBe('2026-12-16T05:20:00.000Z')

    expect(timerNumbers([sessionOn('2026-12-14'), lateNight], WEDNESDAY)).toEqual({
      todaySeconds: 0,
      todaySessions: 0,
      weekSeconds: minutes(55),
      streak: { days: 2, state: 'at_risk' },
    })
  })
})

describe('all tags, always (D-125, D-137)', () => {
  it("sessions with a deleted tag, an unknown one or no tag make streak days and count in This week", () => {
    const sessions = [
      sessionOn('2026-12-13', { tagId: READING_DELETED.id }),
      sessionOn('2026-12-14', { tagId: tagId(99) }),
      sessionOn('2026-12-15', { tagId: null }),
      sessionOn(WEDNESDAY, { tagId: AZ_104.id }),
    ]

    expect(timerNumbers(sessions, WEDNESDAY)).toMatchObject({ weekSeconds: minutes(100), streak: { days: 4, state: 'going' } })
  })
})

describe('This week, Sunday to Saturday (D-31, D-133)', () => {
  it('a session started on Saturday at 23:55 counts in that week; Sunday starts a new one', () => {
    // 23:55 on Saturday, December 19 in Toronto: 04:55 UTC on Sunday.
    const saturdayNight = sessionOn('2026-12-19', { start: '2026-12-20T04:55:00.000Z', focusedSeconds: minutes(25) })
    const sunday = sessionOn('2026-12-20', { focusedSeconds: minutes(40) })
    const firstSunday = sessionOn('2026-12-13', { focusedSeconds: minutes(15) })
    const sessions = [firstSunday, saturdayNight]

    expect(timerNumbers(sessions, '2026-12-19').weekSeconds).toBe(minutes(40))
    expect(timerNumbers(sessions, '2026-12-20').weekSeconds).toBe(0)
    expect(timerNumbers([...sessions, sunday], '2026-12-20').weekSeconds).toBe(minutes(40))
    expect(timerNumbers([...sessions, sunday], '2026-12-26').weekSeconds).toBe(minutes(40))
  })

  it.each([
    // The clocks change on the first day of each of these weeks: 23 hours, then 25.
    ['spring', '2026-03-07', '2026-03-08', '2026-03-14', '2026-03-15'],
    ['autumn', '2026-10-31', '2026-11-01', '2026-11-07', '2026-11-08'],
  ])('a DST week (%s) has the same seven days', (_, before, sunday, saturday, after) => {
    const sessions = [
      sessionOn(before, { focusedSeconds: minutes(15) }),
      sessionOn(sunday, { focusedSeconds: minutes(20) }),
      sessionOn(saturday, { focusedSeconds: minutes(30) }),
      sessionOn(after, { focusedSeconds: minutes(45) }),
    ]

    expect(timerNumbers(sessions, sunday).weekSeconds).toBe(minutes(50))
    expect(timerNumbers(sessions, saturday).weekSeconds).toBe(minutes(50))
  })

  it('counts overlapping time once (D-15, D-127)', () => {
    // Two devices at once: 15:00–15:50 and 15:30–16:20 cover 80 minutes, not 100.
    const sessions = [
      sessionOn('2026-12-14', { start: '2026-12-14T15:00:00.000Z', focusedSeconds: minutes(50) }),
      sessionOn('2026-12-14', { start: '2026-12-14T15:30:00.000Z', focusedSeconds: minutes(50) }),
    ]

    expect(timerNumbers(sessions, WEDNESDAY).weekSeconds).toBe(minutes(80))
  })
})

describe('agreement with the Stats page on All tags (D-135, D-137)', () => {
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
    // Dated 2 days ahead, it counts as today for the streak; 3 days ahead, it doesn't (D-127). Both are in this week.
    ['with days 2 and 3 days ahead', [...weeks, twoAhead, threeAhead], WEDNESDAY, { days: 5, state: 'going' }, minutes(245, 30)],
    ['with only the day 3 days ahead', [...weeks, threeAhead], WEDNESDAY, { days: 4, state: 'at_risk' }, minutes(225, 30)],
    // The 13th and 14th are 1 and 2 days ahead, so they count as today; the 11th is missing.
    ['on the Saturday before', weeks, '2026-12-12', { days: 1, state: 'going' }, minutes(75)],
    ['long after', weeks, '2027-02-01', { days: 0, state: 'none' }, 0],
  ] as const)('This week and the streak equal its This week and current streak: %s', (_, sessions, today, streak, weekSeconds) => {
    const numbers = timerNumbers(sessions, today)
    const stats = statsOn(sessions, today)

    // To the second, then in the words shown and spoken.
    expect(numbers).toMatchObject({ streak, weekSeconds })
    expect(periodTotals(stats.dayTotals, today).week).toBe(numbers.weekSeconds)
    expect(stats.totals.find((total) => total.key === 'week')).toMatchObject({ text: formatTotal(numbers.weekSeconds), spoken: spokenTotal(numbers.weekSeconds) })
    expect({ days: stats.streak.days, state: stats.streak.state }).toEqual(numbers.streak)
    expect(timerStreakView(numbers.streak).value).toBe(stats.streak.text)
    expect(`Current ${timerStreakView(numbers.streak).spoken.replace('Streak', 'streak')}`).toBe(stats.streak.spoken)
  })

  it('Today and Sessions today keep their own rules (D-82, D-121): overlap counted once in the time, both sessions counted', () => {
    expect(timerNumbers(weeks, '2026-12-15')).toMatchObject({ todaySeconds: minutes(80), todaySessions: 2 })
    expect(todayTotalSeconds(weeks, '2026-12-15')).toBe(minutes(80))
    expect(todaySessionCount(weeks, '2026-12-15')).toBe(2)
  })
})

describe('the streak’s words beside the timer (D-131, D-137)', () => {
  const view = (days: number, state: CurrentStreak['state']) => timerStreakView({ days, state })

  it('going: the accent, no "focus today"', () => {
    expect(view(12, 'going')).toEqual({ label: 'Streak', value: '12 days', accent: true, atRiskWords: null, spoken: 'Streak, 12 days' })
  })

  it('one day is "1 day", shown and spoken', () => {
    expect(view(1, 'going')).toMatchObject({ value: '1 day', spoken: 'Streak, 1 day' })
    expect(view(1, 'at_risk')).toMatchObject({ value: '1 day', spoken: 'Streak, 1 day, at risk. Focus today to keep it going.' })
  })

  it('at risk: still the accent, "· focus today", and the Stats page’s sentence with the label "Streak"', () => {
    expect(view(11, 'at_risk')).toEqual({
      label: 'Streak',
      value: '11 days',
      accent: true,
      atRiskWords: '· focus today',
      spoken: 'Streak, 11 days, at risk. Focus today to keep it going.',
    })
  })

  it('0: primary text, not the accent, and no "focus today"', () => {
    expect(view(0, 'none')).toEqual({ label: 'Streak', value: '0 days', accent: false, atRiskWords: null, spoken: 'Streak, 0 days' })
  })

  it('no "·" is ever spoken', () => {
    for (const streak of [view(12, 'going'), view(11, 'at_risk'), view(0, 'none')]) {
      expect(streak.spoken).not.toContain(TIMER_STREAK_WORDS.separator)
    }
  })
})
