import { describe, expect, it } from 'vitest'
import { sessionOn } from '../testing/sessions.ts'
import { daysText, spokenStreak, STATS_WORDS, type StatsLog, statsPageLoading } from './statsPage.ts'

describe('the words that more than one page uses (D-69)', () => {
  it('has the seven days and the twelve months, long and short', () => {
    expect(STATS_WORDS).toMatchObject({ title: 'History', unknownTag: 'Tag', keepItGoing: 'Focus today to keep it going.' })
    expect(STATS_WORDS.days.map((day) => day.slice(0, 3))).toEqual(STATS_WORDS.shortDays)
    expect(STATS_WORDS.months.map((month) => month.slice(0, 3))).toEqual(STATS_WORDS.shortMonths)
    expect([STATS_WORDS.days.length, STATS_WORDS.months.length]).toEqual([7, 12])
  })

  it('says "1 day", not "1 days"', () => {
    expect(daysText(1)).toBe('1 day')
    expect(daysText(0)).toBe('0 days')
    expect(daysText(12)).toBe('12 days')
  })
})

describe('a streak for screen readers (D-131)', () => {
  it.each([
    [3, 'going', 'Current streak, 3 days'],
    [1, 'going', 'Current streak, 1 day'],
    [11, 'at_risk', 'Current streak, 11 days, at risk. Focus today to keep it going.'],
    [0, 'none', 'Current streak, 0 days'],
  ] as const)('%i days, %s: "%s"', (days, state, spoken) => {
    expect(spokenStreak('Current streak', days, state)).toBe(spoken)
  })
})

describe('whether the sessions are still being read (D-134, slice 14b note)', () => {
  const loading = (log: StatsLog): boolean => statsPageLoading(log)

  it('loading: while the database opens, and once it is open while the first read is under way', () => {
    expect(loading({ status: 'opening', sessions: null, sessionsPending: true })).toBe(true)
    expect(loading({ status: 'ready', sessions: null, sessionsPending: true })).toBe(true)
  })

  it('not loading, so a line says why: once the first read failed, the tab stepped aside, or the database didn’t open', () => {
    expect(loading({ status: 'ready', sessions: null, sessionsPending: false })).toBe(false)
    expect(loading({ status: 'stepped_aside', sessions: null, sessionsPending: false })).toBe(false)
    expect(loading({ status: 'closed_by_browser', sessions: null, sessionsPending: false })).toBe(false)
    expect(loading({ status: 'unavailable', sessions: null, sessionsPending: false })).toBe(false)
    // An upgrade waiting for an older tab says so rather than wait in silence.
    expect(loading({ status: 'upgrade_blocked', sessions: null, sessionsPending: true })).toBe(false)
  })

  it('never loading once a list is read, whatever the status says', () => {
    expect(loading({ status: 'ready', sessions: [], sessionsPending: false })).toBe(false)
    expect(loading({ status: 'ready', sessions: [sessionOn('2026-12-18')], sessionsPending: true })).toBe(false)
    expect(loading({ status: 'opening', sessions: [], sessionsPending: true })).toBe(false)
  })
})
