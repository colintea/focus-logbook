import { describe, expect, it } from 'vitest'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { completion } from './completion.ts'
import { dayTotals, lastSevenDays, periodTotals, secondsWithin } from './dayTotals.ts'

/** Seconds per date, as a plain object for readable comparisons. */
const byDate = (sessions: Parameters<typeof dayTotals>[0]) => Object.fromEntries(dayTotals(sessions))

describe('day totals: overlap counted once (spec 5; D-15, D-63, D-127)', () => {
  it('counts the overlap of two sessions on the same date once', () => {
    // 15:00–15:50 and 15:30–16:20 UTC: 50 + 50 minutes, 20 of them at the same time.
    const a = sessionOn('2026-12-19', { start: '2026-12-19T15:00:00.000Z', focusedSeconds: minutes(50) })
    const b = sessionOn('2026-12-19', { start: '2026-12-19T15:30:00.000Z', focusedSeconds: minutes(50) })

    expect(byDate([a, b])).toEqual({ '2026-12-19': minutes(80) })
  })

  it('counts a session inside another once, and fills a pause exactly', () => {
    const long = sessionOn('2026-12-19', { start: '2026-12-19T15:00:00.000Z', focusedSeconds: minutes(60) })
    const inside = sessionOn('2026-12-19', { start: '2026-12-19T15:10:00.000Z', focusedSeconds: minutes(10) })
    expect(byDate([long, inside])).toEqual({ '2026-12-19': minutes(60) })

    // One device pauses 15:20–15:30; another runs 15:20–15:35, over the pause. Together: 15:00–15:50.
    const paused = sessionOn('2026-12-19', { start: '2026-12-19T15:00:00.000Z', stretches: [[0, minutes(20)], [minutes(30), minutes(50)]] })
    const gap = sessionOn('2026-12-19', { start: '2026-12-19T15:20:00.000Z', focusedSeconds: minutes(15) })
    expect(byDate([paused, gap])).toEqual({ '2026-12-19': minutes(50) })
  })

  it('merges by running stretches, not start and end: a pause on one device leaves no overlap', () => {
    // A runs 15:00–15:20 and 15:40–16:00; B runs 15:20–15:40, inside A's start and end.
    const a = sessionOn('2026-12-19', { start: '2026-12-19T15:00:00.000Z', stretches: [[0, minutes(20)], [minutes(40), minutes(60)]] })
    const b = sessionOn('2026-12-19', { start: '2026-12-19T15:20:00.000Z', focusedSeconds: minutes(20) })

    expect(byDate([a, b])).toEqual({ '2026-12-19': minutes(60) })
  })

  it('does not treat stretches that only touch as overlap', () => {
    const first = sessionOn('2026-12-19', { start: '2026-12-19T15:00:00.000Z', focusedSeconds: minutes(25) })
    const next = sessionOn('2026-12-19', { start: '2026-12-19T15:25:00.000Z', focusedSeconds: minutes(25) })

    expect(byDate([first, next])).toEqual({ '2026-12-19': minutes(50) })
  })

  it('never merges the same instants on different local dates (two devices in two time zones)', () => {
    // 04:30 UTC on December 19 is 23:30 on the 18th in Toronto and 04:30 on the 19th in London.
    const toronto = sessionOn('2026-12-18', { start: '2026-12-19T04:30:00.000Z', focusedSeconds: minutes(25), timeZone: 'America/Toronto', utcOffsetMinutes: -300 })
    const london = sessionOn('2026-12-19', { start: '2026-12-19T04:30:00.000Z', focusedSeconds: minutes(25), timeZone: 'Europe/London', utcOffsetMinutes: 0 })

    expect(byDate([toronto, london])).toEqual({ '2026-12-18': minutes(25), '2026-12-19': minutes(25) })
    expect(periodTotals(dayTotals([toronto, london]), '2026-12-19').week).toBe(minutes(50))
  })

  it('with no overlap, equals the sum of focused seconds exactly, odd seconds included', () => {
    const sessions = Array.from({ length: 40 }, (_, index) =>
      sessionOn(`2026-12-${String(10 + (index % 7)).padStart(2, '0')}`, {
        start: `2026-12-${String(10 + (index % 7)).padStart(2, '0')}T${String(index % 24).padStart(2, '0')}:00:00.000Z`,
        stretches: [[0, minutes(10, index)], [minutes(12), minutes(17, 3 * index)]],
      }),
    )
    const sums = new Map<string, number>()
    for (const session of sessions) {
      sums.set(session.localDate, (sums.get(session.localDate) ?? 0) + session.focusedSeconds)
    }

    expect(dayTotals(sessions)).toEqual(sums)
  })

  it('leaves session counts and the completion rate alone', () => {
    const a = sessionOn('2026-12-19', { start: '2026-12-19T15:00:00.000Z', focusedSeconds: minutes(50), outcome: 'completed' })
    const b = sessionOn('2026-12-19', { start: '2026-12-19T15:00:00.000Z', focusedSeconds: minutes(50), outcome: 'stopped_early' })

    expect(byDate([a, b])).toEqual({ '2026-12-19': minutes(50) })
    expect(completion([a, b])).toEqual({ counted: 2, ratePercent: 50 })
  })

  it('has no entry for a date with no sessions', () => {
    expect(dayTotals([]).size).toBe(0)
  })
})

describe('midnight crossing and time zones (D-10, D-11)', () => {
  it('counts a session started at 23:55 entirely toward the day it started', () => {
    // 23:55 in Toronto on December 18 is 04:55 UTC on the 19th; it runs 50 minutes past midnight.
    const lateNight = sessionOn('2026-12-18', { start: '2026-12-19T04:55:00.000Z', focusedSeconds: minutes(50) })
    const totals = dayTotals([lateNight])

    expect(Object.fromEntries(totals)).toEqual({ '2026-12-18': minutes(50) })
    expect(periodTotals(totals, '2026-12-19').today).toBe(0)
    expect(periodTotals(totals, '2026-12-18').today).toBe(minutes(50))
  })

  it('keeps each session on its stored local date after travel between zones', () => {
    // Saved in Tokyo on December 20 (its 00:00 is 15:00 UTC on the 19th), then back in Toronto.
    const tokyo = sessionOn('2026-12-20', { start: '2026-12-19T15:00:00.000Z', timeZone: 'Asia/Tokyo', utcOffsetMinutes: 540 })
    const toronto = sessionOn('2026-12-19', { start: '2026-12-19T16:00:00.000Z' })

    expect(Object.fromEntries(dayTotals([tokyo, toronto]))).toEqual({ '2026-12-20': minutes(25), '2026-12-19': minutes(25) })
  })

  it('treats the DST days in America/Toronto (23 and 25 hours) as one day each', () => {
    // November 1, 2026: 01:30 happens twice, at 05:30 UTC (EDT) and 06:30 UTC (EST).
    const first = sessionOn('2026-11-01', { start: '2026-11-01T05:30:00.000Z', utcOffsetMinutes: -240 })
    const second = sessionOn('2026-11-01', { start: '2026-11-01T06:30:00.000Z', utcOffsetMinutes: -300 })
    // March 8, 2026: 02:00 to 03:00 doesn't exist.
    const spring = sessionOn('2026-03-08', { start: '2026-03-08T06:30:00.000Z', utcOffsetMinutes: -300 })
    const totals = dayTotals([first, second, spring])

    expect(Object.fromEntries(totals)).toEqual({ '2026-11-01': minutes(50), '2026-03-08': minutes(25) })
    expect(periodTotals(totals, '2026-11-07').week).toBe(minutes(50))
    expect(periodTotals(totals, '2026-03-14').week).toBe(minutes(25))
    expect(periodTotals(totals, '2026-03-07').week).toBe(0)
  })
})

describe('stats periods (spec 5, D-127)', () => {
  // 23:55 on Saturday, December 19, 2026 in Toronto.
  const saturdayNight = sessionOn('2026-12-19', { start: '2026-12-20T04:55:00.000Z', focusedSeconds: minutes(50) })
  // 23:55 on Thursday, December 31, 2026 in Toronto.
  const newYearsEve = sessionOn('2026-12-31', { start: '2027-01-01T04:55:00.000Z', focusedSeconds: minutes(30) })

  it('counts a session at 23:55 on a Saturday in that week, not the next (Sunday to Saturday, D-31)', () => {
    const totals = dayTotals([saturdayNight])

    expect(periodTotals(totals, '2026-12-19')).toEqual({ today: minutes(50), week: minutes(50), month: minutes(50), year: minutes(50), allTime: minutes(50) })
    expect(periodTotals(totals, '2026-12-13').week).toBe(minutes(50))
    expect(periodTotals(totals, '2026-12-20')).toEqual({ today: 0, week: 0, month: minutes(50), year: minutes(50), allTime: minutes(50) })
    expect(periodTotals(totals, '2026-12-12').week).toBe(0)
  })

  it('counts a session at 23:55 on December 31 in that year, not the next', () => {
    const totals = dayTotals([newYearsEve])

    expect(periodTotals(totals, '2026-12-31').year).toBe(minutes(30))
    expect(periodTotals(totals, '2027-01-01')).toEqual({ today: 0, week: minutes(30), month: 0, year: 0, allTime: minutes(30) })
  })

  it('uses calendar months, February 29 (2028) included', () => {
    const leapDay = sessionOn('2028-02-29', { focusedSeconds: minutes(40) })
    const march = sessionOn('2028-03-01', { focusedSeconds: minutes(20) })
    const totals = dayTotals([leapDay, march])

    expect(periodTotals(totals, '2028-02-15').month).toBe(minutes(40))
    expect(periodTotals(totals, '2028-02-29').month).toBe(minutes(40))
    expect(periodTotals(totals, '2028-03-01').month).toBe(minutes(20))
    expect(periodTotals(totals, '2028-02-29').week).toBe(minutes(60))
    expect(secondsWithin(totals, '2028-02-01', '2028-02-29')).toBe(minutes(40))
  })

  it('uses calendar years', () => {
    const totals = dayTotals([sessionOn('2026-01-01'), sessionOn('2026-12-31'), sessionOn('2025-12-31'), sessionOn('2027-01-01')])

    expect(periodTotals(totals, '2026-06-15').year).toBe(minutes(50))
    expect(periodTotals(totals, '2026-06-15').allTime).toBe(minutes(100))
  })

  it('counts a session dated after today on its own date: in a period only if its date is in it, and always in all time', () => {
    // Saved in Tokyo on December 20 while it is still December 19 in Toronto.
    const totals = dayTotals([sessionOn('2026-12-20'), sessionOn('2027-01-02')])

    expect(periodTotals(totals, '2026-12-19')).toEqual({ today: 0, week: 0, month: minutes(25), year: minutes(25), allTime: minutes(50) })
    expect(periodTotals(totals, '2026-12-31').week).toBe(minutes(25))
  })

  it('is all zero with no sessions', () => {
    expect(periodTotals(dayTotals([]), '2026-12-19')).toEqual({ today: 0, week: 0, month: 0, year: 0, allTime: 0 })
  })
})

describe('Last 7 days (D-34)', () => {
  it('runs from six days ago to today, with zero days and today marked', () => {
    const totals = dayTotals([sessionOn('2026-12-13', { focusedSeconds: minutes(15) }), sessionOn('2026-12-19', { focusedSeconds: minutes(75) }), sessionOn('2026-12-12')])

    expect(lastSevenDays(totals, '2026-12-19')).toEqual([
      { date: '2026-12-13', seconds: minutes(15), isToday: false },
      { date: '2026-12-14', seconds: 0, isToday: false },
      { date: '2026-12-15', seconds: 0, isToday: false },
      { date: '2026-12-16', seconds: 0, isToday: false },
      { date: '2026-12-17', seconds: 0, isToday: false },
      { date: '2026-12-18', seconds: 0, isToday: false },
      { date: '2026-12-19', seconds: minutes(75), isToday: true },
    ])
  })

  it('leaves out a date after today, and rolls over years and DST days one date at a time', () => {
    const totals = dayTotals([sessionOn('2026-12-20')])

    expect(lastSevenDays(totals, '2026-12-19').every((day) => day.seconds === 0)).toBe(true)
    expect(lastSevenDays(totals, '2027-01-02').map((day) => day.date)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
    expect(lastSevenDays(totals, '2026-03-10').map((day) => day.date)).toEqual(['2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10'])
    expect(lastSevenDays(totals, '2026-11-03').map((day) => day.date)).toEqual(['2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03'])
    expect(lastSevenDays(totals, '2028-03-02').map((day) => day.date)).toEqual(['2028-02-25', '2028-02-26', '2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01', '2028-03-02'])
  })

  it('counts overlap once per day, as the totals do', () => {
    const a = sessionOn('2026-12-19', { start: '2026-12-19T15:00:00.000Z', focusedSeconds: minutes(50) })
    const b = sessionOn('2026-12-19', { start: '2026-12-19T15:30:00.000Z', focusedSeconds: minutes(50) })

    expect(lastSevenDays(dayTotals([a, b]), '2026-12-19')[6].seconds).toBe(minutes(80))
  })
})
