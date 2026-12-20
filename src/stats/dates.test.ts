import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  addDays,
  dateFromDayNumber,
  dateOf,
  dayNumber,
  daysBetween,
  dayOfMonth,
  daysInMonth,
  isLeapYear,
  isWithin,
  monthEnd,
  monthOf,
  monthStart,
  weekdayOf,
  weekEnd,
  weekStart,
  yearEnd,
  yearOf,
  yearStart,
} from './dates.ts'

// The date arithmetic must never read the machine's time zone (D-127). This
// file runs under America/Toronto, whose DST changes on 2026-03-08 and
// 2026-11-01 would show up as a day lost or repeated in code that adds 24
// hours to local midnights. The first test proves the zone took effect.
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

describe('day numbers', () => {
  it('counts days from 1970-01-01', () => {
    expect(dayNumber('1970-01-01')).toBe(0)
    expect(dayNumber('1970-01-02')).toBe(1)
    expect(dayNumber('1969-12-31')).toBe(-1)
    expect(dayNumber('2026-12-19')).toBe(20_806)
  })

  it('turns back into the same date, every day from 1899 to 2101', () => {
    for (let day = dayNumber('1899-01-01'); day <= dayNumber('2101-12-31'); day += 1) {
      const expected = new Date(day * 86_400_000).toISOString().slice(0, 10)
      expect(dateFromDayNumber(day)).toBe(expected)
      expect(dayNumber(expected)).toBe(day)
    }
  })
})

describe('adding days (calendar days, never 24 hours)', () => {
  it.each([
    ['2026-03-07', 1, '2026-03-08'],
    ['2026-03-08', 1, '2026-03-09'],
    ['2026-03-09', -1, '2026-03-08'],
    ['2026-10-31', 1, '2026-11-01'],
    ['2026-11-01', 1, '2026-11-02'],
    ['2026-11-02', -1, '2026-11-01'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2028-02-29', 1, '2028-03-01'],
    ['2028-03-01', -1, '2028-02-29'],
    ['2027-02-28', 1, '2027-03-01'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2027-01-01', -1, '2026-12-31'],
    ['2026-12-19', 0, '2026-12-19'],
    ['2026-12-19', 365, '2027-12-19'],
    ['2028-01-01', 366, '2029-01-01'],
  ])('%s + %i = %s', (date, count, expected) => {
    expect(addDays(date, count)).toBe(expected)
  })

  it('makes the DST days in America/Toronto (23 and 25 hours) and February 29 one day each', () => {
    expect(daysBetween('2026-03-08', '2026-03-09')).toBe(1)
    expect(daysBetween('2026-03-07', '2026-03-08')).toBe(1)
    expect(daysBetween('2026-11-01', '2026-11-02')).toBe(1)
    expect(daysBetween('2026-10-31', '2026-11-01')).toBe(1)
    expect(daysBetween('2028-02-29', '2028-03-01')).toBe(1)
    expect(daysBetween('2028-02-28', '2028-02-29')).toBe(1)
    expect(daysBetween('2026-01-01', '2026-12-31')).toBe(364)
    expect(daysBetween('2028-01-01', '2028-12-31')).toBe(365)
  })

  it('walks every day of 2026 and 2028 one day at a time, with no date skipped or repeated', () => {
    for (const year of [2026, 2028]) {
      const seen: string[] = []
      for (let date = yearStart(year); yearOf(date) === year; date = addDays(date, 1)) {
        seen.push(date)
      }
      expect(seen).toHaveLength(isLeapYear(year) ? 366 : 365)
      expect(new Set(seen).size).toBe(seen.length)
      expect(seen).toContain(year === 2026 ? '2026-11-01' : '2028-02-29')
    }
  })
})

describe('weekdays and weeks (Sunday to Saturday, D-31)', () => {
  it.each([
    ['1970-01-01', 4],
    ['2026-01-01', 4],
    ['2026-03-08', 0],
    ['2026-11-01', 0],
    ['2026-12-19', 6],
    ['2026-12-20', 0],
    ['2028-01-01', 6],
    ['2028-02-29', 2],
    ['2028-12-31', 0],
    ['1969-12-31', 3],
  ])('%s is weekday %i (0 = Sunday)', (date, weekday) => {
    expect(weekdayOf(date)).toBe(weekday)
  })

  it('starts each week on the Sunday on or before the date, and ends it on the Saturday', () => {
    expect(weekStart('2026-12-19')).toBe('2026-12-13')
    expect(weekEnd('2026-12-19')).toBe('2026-12-19')
    expect(weekStart('2026-12-13')).toBe('2026-12-13')
    expect(weekEnd('2026-12-13')).toBe('2026-12-19')
    expect(weekStart('2026-12-20')).toBe('2026-12-20')
    expect(weekStart('2026-01-01')).toBe('2025-12-28')
    expect(weekEnd('2026-12-31')).toBe('2027-01-02')
    expect(weekStart('2028-03-01')).toBe('2028-02-27')
    expect(weekStart('2026-11-04')).toBe('2026-11-01')
  })
})

describe('months and years', () => {
  it.each([
    [2024, true],
    [2026, false],
    [2028, true],
    [1900, false],
    [2000, true],
    [2100, false],
  ])('%i is a leap year: %s', (year, leap) => {
    expect(isLeapYear(year)).toBe(leap)
  })

  it('gives February 29 days in a leap year and 28 otherwise', () => {
    expect(daysInMonth(2028, 2)).toBe(29)
    expect(daysInMonth(2026, 2)).toBe(28)
    expect(daysInMonth(2000, 2)).toBe(29)
    expect(daysInMonth(2100, 2)).toBe(28)
    expect([1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((month) => daysInMonth(2026, month))).toEqual([31, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])
  })

  it('finds the first and last day of a month and a year', () => {
    expect(monthStart('2028-02-17')).toBe('2028-02-01')
    expect(monthEnd('2028-02-17')).toBe('2028-02-29')
    expect(monthEnd('2026-02-17')).toBe('2026-02-28')
    expect(monthEnd('2026-12-19')).toBe('2026-12-31')
    expect(monthEnd('2026-04-01')).toBe('2026-04-30')
    expect(yearStart(2026)).toBe('2026-01-01')
    expect(yearEnd(2026)).toBe('2026-12-31')
    expect(yearOf('2028-02-29')).toBe(2028)
    expect(dateOf(2026, 3, 8)).toBe('2026-03-08')
  })

  it('checks a date against a range, both ends included', () => {
    expect(isWithin('2026-12-13', '2026-12-13', '2026-12-19')).toBe(true)
    expect(isWithin('2026-12-19', '2026-12-13', '2026-12-19')).toBe(true)
    expect(isWithin('2026-12-20', '2026-12-13', '2026-12-19')).toBe(false)
    expect(isWithin('2026-12-12', '2026-12-13', '2026-12-19')).toBe(false)
  })
})

describe('month and day of a date', () => {
  it('reads them from the date, not from Date', () => {
    expect([monthOf('2028-02-29'), dayOfMonth('2028-02-29')]).toEqual([2, 29])
    expect([monthOf('2026-12-01'), dayOfMonth('2026-12-01')]).toEqual([12, 1])
  })
})
