import { describe, expect, it } from 'vitest'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { formatTotal, spokenTotal, todaySessionCount, todayTotalSeconds } from './today.ts'

/** A valid session on `localDate`, focused for `focusedSeconds` in one stretch from `start` (UTC). */
const session = (localDate: string, focusedSeconds: number, start?: string) => sessionOn(localDate, { focusedSeconds, start })

describe("today's total (spec 6.2, D-82, D-135)", () => {
  it("counts only the sessions with today's local date", () => {
    const sessions = [
      session('2026-12-09', minutes(25)),
      session('2026-12-10', minutes(25), '2026-12-10T14:00:00.000Z'),
      session('2026-12-10', minutes(50), '2026-12-10T15:00:00.000Z'),
      session('2026-12-11', minutes(25)),
    ]

    expect(todayTotalSeconds(sessions, '2026-12-10')).toBe(minutes(75))
    expect(todayTotalSeconds(sessions, '2026-12-12')).toBe(0)
    expect(todayTotalSeconds([], '2026-12-10')).toBe(0)
  })

  it('sums seconds before rounding: two 15:30 sessions make 31m, not 30m', () => {
    const total = todayTotalSeconds(
      [session('2026-12-10', minutes(15, 30), '2026-12-10T14:00:00.000Z'), session('2026-12-10', minutes(15, 30), '2026-12-10T15:00:00.000Z')],
      '2026-12-10',
    )

    expect(total).toBe(minutes(31))
    expect(formatTotal(total)).toBe('31m')
  })

  it('leaves out a session that started at 23:55 the day before, though it ended after midnight (D-11)', () => {
    // It started at 23:55 on 2026-12-09 in Toronto (04:55 UTC on the 10th), so that is its local date.
    const lateNight = session('2026-12-09', minutes(25), '2026-12-10T04:55:00.000Z')
    expect(todayTotalSeconds([lateNight], '2026-12-10')).toBe(0)
    expect(todayTotalSeconds([lateNight], '2026-12-09')).toBe(minutes(25))
  })

  it('counts overlapping time once, as the Stats page does (D-15, D-127, D-135)', () => {
    // Two devices at once: 14:00–14:25 and 14:10–14:40 cover 40 minutes, not 55.
    const sessions = [session('2026-12-10', minutes(25), '2026-12-10T14:00:00.000Z'), session('2026-12-10', minutes(30), '2026-12-10T14:10:00.000Z')]

    expect(todayTotalSeconds(sessions, '2026-12-10')).toBe(minutes(40))
    // Sessions today ignores overlap: both count (D-127).
    expect(todaySessionCount(sessions, '2026-12-10')).toBe(2)
  })

  it("never merges today's time with another date's, even when the times overlap (D-127)", () => {
    // Saved on another device with a different local date, over the same UTC minutes: today keeps its own 25 minutes.
    const sessions = [session('2026-12-10', minutes(25), '2026-12-10T14:00:00.000Z'), session('2026-12-09', minutes(25), '2026-12-10T14:00:00.000Z')]

    expect(todayTotalSeconds(sessions, '2026-12-10')).toBe(minutes(25))
  })
})

describe('Sessions today in the pop-out (D-121)', () => {
  it("counts only the sessions with today's local date, whatever their length", () => {
    const sessions = [
      session('2026-12-09', 25 * 60),
      session('2026-12-10', 15 * 60),
      session('2026-12-10', 50 * 60),
      session('2026-12-10', 25 * 60),
      session('2026-12-11', 25 * 60),
    ]

    expect(todaySessionCount(sessions, '2026-12-10')).toBe(3)
    expect(todaySessionCount(sessions, '2026-12-12')).toBe(0)
    expect(todaySessionCount([], '2026-12-10')).toBe(0)
  })

  it("never counts yesterday's sessions, not even one that ended after midnight (D-11)", () => {
    const yesterday = [session('2026-12-09', 25 * 60), session('2026-12-09', 25 * 60)]

    expect(todaySessionCount(yesterday, '2026-12-10')).toBe(0)
    expect(todaySessionCount(yesterday, '2026-12-09')).toBe(2)
  })
})

describe('formatTotal: whole minutes, rounded down (D-82)', () => {
  it.each([
    [0, '0m'],
    [59, '0m'],
    [60, '1m'],
    [59 * 60 + 59, '59m'],
    [60 * 60, '1h'],
    [65 * 60, '1h 5m'],
    [75 * 60, '1h 15m'],
    [120 * 60 + 59, '2h'],
    [10 * 60 * 60 + 1 * 60, '10h 1m'],
  ])('%i seconds → %s', (seconds, shown) => {
    expect(formatTotal(seconds)).toBe(shown)
  })
})

describe('number format from 100 hours: hours only (spec 5, D-127)', () => {
  it.each([
    [99 * 3600 + 59 * 60, '99h 59m', '99 hours 59 minutes'],
    [99 * 3600 + 59 * 60 + 59, '99h 59m', '99 hours 59 minutes'],
    [100 * 3600, '100h', '100 hours'],
    [100 * 3600 + 59 * 60 + 59, '100h', '100 hours'],
    [101 * 3600 + 1 * 60, '101h', '101 hours'],
    [312 * 3600 + 30 * 60, '312h', '312 hours'],
    [10_000 * 3600 + 15 * 60, '10000h', '10000 hours'],
  ])('%i seconds → %s, spoken "%s"', (seconds, shown, spoken) => {
    expect(formatTotal(seconds)).toBe(shown)
    expect(spokenTotal(seconds)).toBe(spoken)
  })

  it('leaves everything under 100 hours as it was: "1h 15m", "1 hour 15 minutes"', () => {
    expect(formatTotal(75 * 60)).toBe('1h 15m')
    expect(spokenTotal(75 * 60)).toBe('1 hour 15 minutes')
    expect(formatTotal(99 * 3600)).toBe('99h')
    expect(spokenTotal(99 * 3600 + 60)).toBe('99 hours 1 minute')
  })
})

describe('spokenTotal: the same total in words for screen readers, singular and plural', () => {
  it.each([
    [0, '0 minutes'],
    [59, '0 minutes'],
    [60, '1 minute'],
    [2 * 60, '2 minutes'],
    [59 * 60 + 59, '59 minutes'],
    [60 * 60, '1 hour'],
    [61 * 60, '1 hour 1 minute'],
    [65 * 60, '1 hour 5 minutes'],
    [75 * 60, '1 hour 15 minutes'],
    [120 * 60 + 59, '2 hours'],
    [121 * 60, '2 hours 1 minute'],
  ])('%i seconds → %s', (seconds, spoken) => {
    expect(spokenTotal(seconds)).toBe(spoken)
  })

  it('rounds down exactly as the shown total does, up to 99 hours 59 minutes', () => {
    for (const seconds of [99 * 3600 + 59 * 60 + 59, 99 * 3600 + 60, 99 * 3600]) {
      const shown = formatTotal(seconds).replace('h', ' hour').replace('m', ' minute')
      expect(spokenTotal(seconds).replace(/s\b/g, '')).toBe(shown)
    }
  })

  it('rounds down exactly as the shown total does', () => {
    for (let seconds = 0; seconds <= 3 * 60 * 60; seconds += 7) {
      const shown = formatTotal(seconds).replace('h', ' hour').replace('m', ' minute')
      expect(spokenTotal(seconds).replace(/s\b/g, '')).toBe(shown)
    }
  })
})
