import { describe, expect, it } from 'vitest'
import { addDays } from './dates.ts'
import { currentStreak, streaks } from './streaks.ts'

/** The `count` consecutive dates ending on `last`. */
const run = (last: string, count: number): string[] => Array.from({ length: count }, (_, index) => addDays(last, index - count + 1))

describe('current streak (spec 4; D-12, D-127)', () => {
  it('is going when today is a streak day, counting back over consecutive days', () => {
    expect(currentStreak(run('2026-12-19', 5), '2026-12-19')).toEqual({ days: 5, state: 'going' })
    expect(currentStreak(['2026-12-19'], '2026-12-19')).toEqual({ days: 1, state: 'going' })
  })

  it('is at risk when the latest streak day is yesterday, and still counts its days', () => {
    expect(currentStreak(run('2026-12-18', 4), '2026-12-19')).toEqual({ days: 4, state: 'at_risk' })
    expect(currentStreak(['2026-12-18'], '2026-12-19')).toEqual({ days: 1, state: 'at_risk' })
  })

  it('is 0 when the latest streak day is two or more days ago', () => {
    expect(currentStreak(run('2026-12-17', 6), '2026-12-19')).toEqual({ days: 0, state: 'none' })
    expect(currentStreak(['2026-11-01'], '2026-12-19')).toEqual({ days: 0, state: 'none' })
    expect(currentStreak([], '2026-12-19')).toEqual({ days: 0, state: 'none' })
  })

  it('shows a streak that includes today as at risk once today becomes the next date (00:00), not 0', () => {
    const dates = run('2026-12-19', 3)

    expect(currentStreak(dates, '2026-12-19')).toEqual({ days: 3, state: 'going' })
    expect(currentStreak(dates, '2026-12-20')).toEqual({ days: 3, state: 'at_risk' })
    expect(currentStreak(dates, '2026-12-21')).toEqual({ days: 0, state: 'none' })
  })

  it('stops at a missed day', () => {
    // December 16 has no session: only the 17th to 19th count.
    const dates = [...run('2026-12-15', 10), ...run('2026-12-19', 3)]

    expect(currentStreak(dates, '2026-12-19')).toEqual({ days: 3, state: 'going' })
  })

  it('counts a streak day after today as today, so it keeps the streak going', () => {
    // A session saved in Tokyo on December 20 while it is still the 19th in Toronto.
    expect(currentStreak([...run('2026-12-18', 3), '2026-12-20'], '2026-12-19')).toEqual({ days: 4, state: 'going' })
    expect(currentStreak([...run('2026-12-19', 3), '2026-12-20'], '2026-12-19')).toEqual({ days: 3, state: 'going' })
  })

  it('counts a streak day up to 2 days ahead as today, and leaves out one 3 or more days ahead (D-127)', () => {
    // UTC+14 to UTC−12 is 26 hours: a local date can be at most 2 days ahead of today's.
    expect(currentStreak(['2026-12-21'], '2026-12-19')).toEqual({ days: 1, state: 'going' })
    expect(currentStreak(['2026-12-22'], '2026-12-19')).toEqual({ days: 0, state: 'none' })
    expect(currentStreak([...run('2026-12-18', 2), '2026-12-21'], '2026-12-19')).toEqual({ days: 3, state: 'going' })
    expect(currentStreak([...run('2026-12-18', 2), '2026-12-22'], '2026-12-19')).toEqual({ days: 2, state: 'at_risk' })
    // Across a year end: December 31 + 2 is January 2.
    expect(currentStreak(['2027-01-02'], '2026-12-31')).toEqual({ days: 1, state: 'going' })
    expect(currentStreak(['2027-01-03'], '2026-12-31')).toEqual({ days: 0, state: 'none' })
  })

  it('never lets a day 3 weeks ahead (a wrong clock) keep a broken streak going or turn at risk into going', () => {
    const farAhead = '2027-01-09'

    // Nothing today or yesterday: the streak is over, whatever is dated in January.
    expect(currentStreak([...run('2026-12-16', 5), farAhead], '2026-12-19')).toEqual({ days: 0, state: 'none' })
    expect(currentStreak([farAhead], '2026-12-19')).toEqual({ days: 0, state: 'none' })
    // Last streak day yesterday: still at risk, not going.
    expect(currentStreak([...run('2026-12-18', 4), farAhead], '2026-12-19')).toEqual({ days: 4, state: 'at_risk' })
    // Once its date arrives, it is today's streak day like any other.
    expect(currentStreak([farAhead], farAhead)).toEqual({ days: 1, state: 'going' })
  })

  it('is broken by a gap of two days, even with a streak day after today', () => {
    // December 17 and 18 have no session.
    expect(currentStreak([...run('2026-12-16', 5), '2026-12-20'], '2026-12-19')).toEqual({ days: 1, state: 'going' })
    expect(currentStreak(run('2026-12-16', 5), '2026-12-19')).toEqual({ days: 0, state: 'none' })
  })

  it('crosses month and year ends, February 29 and DST days one date at a time', () => {
    expect(currentStreak(run('2027-01-02', 5), '2027-01-02').days).toBe(5)
    expect(currentStreak(['2028-02-28', '2028-02-29', '2028-03-01'], '2028-03-01').days).toBe(3)
    expect(currentStreak(['2028-02-28', '2028-03-01'], '2028-03-01').days).toBe(1)
    expect(currentStreak(['2026-03-07', '2026-03-08', '2026-03-09'], '2026-03-09').days).toBe(3)
    expect(currentStreak(['2026-10-31', '2026-11-01', '2026-11-02'], '2026-11-02').days).toBe(3)
  })

  it('counts a date with several sessions once', () => {
    expect(currentStreak(['2026-12-19', '2026-12-19', '2026-12-18', '2026-12-18'], '2026-12-19')).toEqual({ days: 2, state: 'going' })
  })
})

describe('longest streak (spec 4, D-127)', () => {
  it('is the longest run ever, not the current one', () => {
    const dates = [...run('2026-06-30', 12), ...run('2026-12-19', 3)]

    expect(streaks(dates, '2026-12-19')).toEqual({ current: { days: 3, state: 'going' }, longest: 12 })
    expect(streaks(dates, '2026-12-25')).toEqual({ current: { days: 0, state: 'none' }, longest: 12 })
  })

  it('is the current run when that is the longest', () => {
    expect(streaks([...run('2026-06-30', 2), ...run('2026-12-18', 7)], '2026-12-19')).toEqual({ current: { days: 7, state: 'at_risk' }, longest: 7 })
  })

  it('includes future-dated days on their own dates, and is never shorter than the current streak', () => {
    // December 21 and 22 make a run of two on their own dates.
    expect(streaks(['2026-12-21', '2026-12-22'], '2026-12-19')).toEqual({ current: { days: 1, state: 'going' }, longest: 2 })
    // The 20th counts as today for the current streak (17th to 19th, plus the 20th as the 19th: 3 days),
    // but on its own date it is two days after the 18th: the longest run of stored dates is 2.
    expect(streaks(['2026-12-17', '2026-12-18', '2026-12-20'], '2026-12-19')).toEqual({ current: { days: 3, state: 'going' }, longest: 3 })
  })

  it('still counts a day 3 or more days ahead on its own date', () => {
    expect(streaks(['2027-01-09'], '2026-12-19')).toEqual({ current: { days: 0, state: 'none' }, longest: 1 })
    // Two days up to yesterday, then a run of three in January: the January run is the longest.
    expect(streaks([...run('2026-12-18', 2), ...run('2027-01-11', 3)], '2026-12-19')).toEqual({ current: { days: 2, state: 'at_risk' }, longest: 3 })
    // December 22 is 3 days ahead: left out of the current streak, but on its own date it joins the 21st.
    expect(streaks(['2026-12-21', '2026-12-22'], '2026-12-19')).toEqual({ current: { days: 1, state: 'going' }, longest: 2 })
  })

  it('is 0 with no streak days, and counts a date with several sessions once', () => {
    expect(streaks([], '2026-12-19')).toEqual({ current: { days: 0, state: 'none' }, longest: 0 })
    expect(streaks(['2026-12-01', '2026-12-01', '2026-12-02'], '2026-12-19').longest).toBe(2)
  })

  it('accepts any iterable of dates, read once', () => {
    function* dates() {
      yield* run('2026-12-19', 4)
    }
    expect(streaks(dates(), '2026-12-19')).toEqual({ current: { days: 4, state: 'going' }, longest: 4 })
  })
})
