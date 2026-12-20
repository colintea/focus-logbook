import { describe, expect, it } from 'vitest'
import { formatTotal, spokenTotal, todaySessionCount, todayTotalSeconds } from './today.ts'

const session = (localDate: string, focusedSeconds: number) => ({ localDate, focusedSeconds })

describe("today's total (spec 6.2, D-82)", () => {
  it("counts only the sessions with today's local date", () => {
    const sessions = [
      session('2026-12-09', 25 * 60),
      session('2026-12-10', 25 * 60),
      session('2026-12-10', 50 * 60),
      session('2026-12-11', 25 * 60),
    ]

    expect(todayTotalSeconds(sessions, '2026-12-10')).toBe(75 * 60)
    expect(todayTotalSeconds(sessions, '2026-12-12')).toBe(0)
    expect(todayTotalSeconds([], '2026-12-10')).toBe(0)
  })

  it('sums seconds before rounding: two 15:30 sessions make 31m, not 30m', () => {
    const total = todayTotalSeconds([session('2026-12-10', 15 * 60 + 30), session('2026-12-10', 15 * 60 + 30)], '2026-12-10')

    expect(total).toBe(31 * 60)
    expect(formatTotal(total)).toBe('31m')
  })

  it('leaves out a session that started at 23:55 the day before, though it ended after midnight (D-11)', () => {
    // It started on 2026-12-09, so that is its local date.
    expect(todayTotalSeconds([session('2026-12-09', 25 * 60)], '2026-12-10')).toBe(0)
    expect(todayTotalSeconds([session('2026-12-09', 25 * 60)], '2026-12-09')).toBe(25 * 60)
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
