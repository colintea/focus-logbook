import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { SessionRecord } from '../timer/session.ts'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { addDays, dayOfMonth, monthOf, weekdayOf, weekEnd, weekStart, yearOf } from './dates.ts'
import { heatMapCell, heatMapKey } from './heatGrid.ts'
import { HALF_YEAR_DAYS, HISTORY_WORDS, type HistoryArrow, historyDay, type HistoryHalf, historyHalf, historyNumbers, type HistoryNumbers, historyPlace, historySentence, historySquare, type LinePart, sessionsToCount } from './history.ts'
import { STATS_WORDS } from './statsPage.ts'

// The top of History (slice R7a). Each rule is named with its number in the
// slice's brief: S the sentence, B the bars, G the grid, A the arrows, Y the
// year's line, V the squares. This file runs under America/Toronto, like
// dates.test.ts: a local date read as a Date would fall on the day before.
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

/** The numbers of a page that has some. */
function numbersOf(sessions: readonly SessionRecord[], today: string): HistoryNumbers {
  const numbers = historyNumbers(sessions, today)
  if (numbers === null) {
    throw new Error('No sessions')
  }
  return numbers
}

const halfOf = (sessions: readonly SessionRecord[], today: string, back = 0): HistoryHalf => historyHalf(numbersOf(sessions, today), today, back)

const text = (parts: readonly LinePart[]): string => parts.map((part) => part.text).join('')
const spoken = (parts: readonly LinePart[]): string => parts.map((part) => part.spoken).join('')
const strongOnes = (parts: readonly LinePart[]): string[] => parts.filter((part) => part.strong).map((part) => part.text)

const sentenceOf = (sessions: readonly SessionRecord[], today: string, hasTrouble = false): string => text(historySentence(numbersOf(sessions, today), hasTrouble))
const yearOfPage = (sessions: readonly SessionRecord[], today: string, back = 0): string => text(halfOf(sessions, today, back).yearLine)

/** A session of whole minutes on a date. */
const session = (date: string, count = 25): SessionRecord => sessionOn(date, { focusedSeconds: minutes(count) })
const on = (count: number, ...dates: readonly string[]): SessionRecord[] => dates.map((date) => session(date, count))

/** The two arrows of a half year that has them. */
function arrowsOf(half: HistoryHalf): { readonly earlier: HistoryArrow; readonly later: HistoryArrow } {
  if (half.arrows === null) {
    throw new Error('No arrows')
  }
  return half.arrows
}

/** Every day of the grid in date order: down each column, then the next. */
const daysOf = (half: HistoryHalf): string[] => half.rows[0].flatMap((_, week) => half.rows.map((row) => row[week].date))
const focusableDays = (half: HistoryHalf): string[] =>
  half.rows
    .flat()
    .filter((cell) => cell.focusable)
    .map((cell) => cell.date)
    .sort()

/** A cell that can be focused, or an error. */
function dayIn(half: HistoryHalf, date: string) {
  const cell = heatMapCell(half, date)
  if (cell === null || !cell.focusable) {
    throw new Error(`${date} can't be focused`)
  }
  return cell
}

describe('the machine time zone for this file', () => {
  it('is America/Toronto: UTC-4 in July, UTC-5 in January', () => {
    expect(new Date(Date.UTC(2026, 6, 1, 12)).getTimezoneOffset()).toBe(240)
    expect(new Date(Date.UTC(2026, 0, 1, 12)).getTimezoneOffset()).toBe(300)
  })
})

// 2026-12-20 is a Sunday, 2026-12-21 a Monday, 2026-12-26 a Saturday.

describe("History's sentence (D-153, D-159, D-182)", () => {
  it('S1: has the time of the week, Sunday to Saturday, and the streak', () => {
    const sessions = [...on(60, '2026-12-20', '2026-12-21', '2026-12-22'), session('2026-12-23', 10)]
    expect(sentenceOf(sessions, '2026-12-23')).toBe('3h 10m this week, and 4 days in a row.')
  })

  it("S1: the week starts on Sunday, so the Saturday before isn't in it", () => {
    const sessions = [session('2026-12-19', 60), session('2026-12-20', 40)]
    expect(numbersOf(sessions, '2026-12-20').weekSeconds).toBe(minutes(40))
    expect(numbersOf(sessions, '2026-12-19').weekSeconds).toBe(minutes(60))
  })

  it('S1: a session dated later in the week counts, and one dated next week does not', () => {
    const sessions = [session('2026-12-21', 30), session('2026-12-26', 60), session('2026-12-27', 90)]
    expect(numbersOf(sessions, '2026-12-21').weekSeconds).toBe(minutes(90))
  })

  it('S1: its numbers are the semibold parts', () => {
    const sessions = on(95, '2026-12-22', '2026-12-23')
    expect(strongOnes(historySentence(numbersOf(sessions, '2026-12-23'), false))).toEqual(['3h 10m', '2 days'])
  })

  it('V1: the time is heard in words', () => {
    const sessions = on(95, '2026-12-22', '2026-12-23')
    expect(spoken(historySentence(numbersOf(sessions, '2026-12-23'), false))).toBe('3 hours 10 minutes this week, and 2 days in a row.')
  })

  it('S2: a streak of 1 is not mentioned, going or at risk', () => {
    expect(sentenceOf(on(50, '2026-12-23'), '2026-12-23')).toBe('50m this week.')
    expect(sentenceOf(on(50, '2026-12-22'), '2026-12-23')).toBe('50m this week.')
  })

  it('S2: a streak shows from 2 days', () => {
    expect(sentenceOf(on(25, '2026-12-22', '2026-12-23'), '2026-12-23')).toBe('50m this week, and 2 days in a row.')
  })

  it('S3: with nothing this week it starts with "Nothing yet this week"', () => {
    expect(sentenceOf(on(50, '2026-11-02'), '2026-12-23')).toBe('Nothing yet this week.')
    expect(strongOnes(historySentence(numbersOf(on(50, '2026-11-02'), '2026-12-23'), false))).toEqual(['Nothing yet'])
  })

  it('S3, S4: on a Sunday with a streak at risk both show', () => {
    expect(sentenceOf(on(50, '2026-12-17', '2026-12-18', '2026-12-19'), '2026-12-20')).toBe('Nothing yet this week, and 3 days in a row. Focus today to keep it going.')
  })

  it('S4: at risk from 2 days it ends with the reminder', () => {
    expect(sentenceOf(on(25, '2026-12-21', '2026-12-22'), '2026-12-23')).toBe('50m this week, and 2 days in a row. Focus today to keep it going.')
  })

  it('S4: the reminder goes when a session dated today is saved', () => {
    const before = on(25, '2026-12-21', '2026-12-22')
    expect(sentenceOf([...before, session('2026-12-23')], '2026-12-23')).toBe('1h 15m this week, and 3 days in a row.')
  })

  it('S4: one dated 1 or 2 days ahead clears it too, and one 3 days ahead does not (D-181)', () => {
    const before = on(25, '2026-12-20', '2026-12-21')
    expect(sentenceOf([...before, session('2026-12-23')], '2026-12-22')).toBe('1h 15m this week, and 3 days in a row.')
    expect(sentenceOf([...before, session('2026-12-24')], '2026-12-22')).toBe('1h 15m this week, and 3 days in a row.')
    expect(sentenceOf([...before, session('2026-12-25')], '2026-12-22')).toBe('1h 15m this week, and 2 days in a row. Focus today to keep it going.')
  })

  it('S5: a line about trouble takes the reminder away, and nothing else', () => {
    const atRisk = on(25, '2026-12-21', '2026-12-22')
    expect(sentenceOf(atRisk, '2026-12-23', true)).toBe('50m this week, and 2 days in a row.')
    const going = on(25, '2026-12-22', '2026-12-23')
    expect(sentenceOf(going, '2026-12-23', true)).toBe(sentenceOf(going, '2026-12-23', false))
    expect(sentenceOf(on(50, '2026-11-02'), '2026-12-23', true)).toBe('Nothing yet this week.')
  })
})

describe('the last 7 days (D-34, D-153, D-182)', () => {
  const bars = (sessions: readonly SessionRecord[], today: string) => numbersOf(sessions, today).bars

  it('B1: seven days ending today, today last', () => {
    const shown = bars(on(25, '2026-12-23'), '2026-12-23')
    expect(shown.map((bar) => bar.date)).toEqual(['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'])
    expect(shown.map((bar) => bar.label)).toEqual(['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Today'])
    expect(shown.map((bar) => bar.isToday)).toEqual([false, false, false, false, false, false, true])
  })

  it('B1: a session dated after today has no bar, and does not scale the others', () => {
    const sessions = [session('2026-12-22', 30), session('2026-12-23', 60), session('2026-12-24', 600)]
    const shown = bars(sessions, '2026-12-23')
    expect(shown[shown.length - 1].date).toBe('2026-12-23')
    expect(shown.map((bar) => bar.height)).toEqual([3, 3, 3, 3, 3, 62, 124])
  })

  it('B2: the busiest day is 124 px and the others follow it', () => {
    const sessions = [session('2026-12-20', 200), session('2026-12-21', 100), session('2026-12-22', 50), session('2026-12-23', 150)]
    expect(bars(sessions, '2026-12-23').map((bar) => bar.height)).toEqual([3, 3, 3, 124, 62, 31, 93])
  })

  it('B2: with less than an hour on the busiest day it is 124 px too: the one-hour floor is gone', () => {
    const sessions = [session('2026-12-22', 15), session('2026-12-23', 30)]
    expect(bars(sessions, '2026-12-23').map((bar) => bar.height)).toEqual([3, 3, 3, 3, 3, 62, 124])
  })

  it('B2: a day with nothing is a 3 px line with 0m above it, also when all seven are', () => {
    const shown = bars(on(25, '2026-11-02'), '2026-12-23')
    expect(shown.map((bar) => [bar.isEmpty, bar.height, bar.time.join(' ')])).toEqual(Array.from({ length: 7 }, () => [true, 3, '0m']))
  })

  it('B2: a short day beside a very long one is never thinner than the line of an empty one', () => {
    const shown = bars([session('2026-12-22', 15), session('2026-12-23', 1200)], '2026-12-23')
    expect(shown[5]).toMatchObject({ isEmpty: false, height: 3 })
  })

  it('V1: each is heard as a day with its time', () => {
    const shown = bars([session('2026-12-18', 100), session('2026-12-22', 60), session('2026-12-23', 25)], '2026-12-23')
    expect(shown.map((bar) => bar.spoken)).toEqual([
      'Thursday, 0 minutes',
      'Friday, 1 hour 40 minutes',
      'Saturday, 0 minutes',
      'Sunday, 0 minutes',
      'Monday, 0 minutes',
      'Tuesday, 1 hour',
      'Today, 25 minutes',
    ])
  })

  it('V2: a time with hours and minutes is in two parts, one with only one of them in one', () => {
    const shown = bars([session('2026-12-21', 645), session('2026-12-22', 60), session('2026-12-23', 25)], '2026-12-23')
    expect(shown.map((bar) => bar.time)).toEqual([['0m'], ['0m'], ['0m'], ['0m'], ['10h', '45m'], ['1h'], ['25m']])
  })
})

describe('the grid (D-124, D-126, D-153, D-181, D-182)', () => {
  const old = session('2020-05-05')

  it('G1: 26 weeks ending with the current one, Sunday at the top', () => {
    const half = halfOf([old], '2026-12-23')
    expect(half.rows).toHaveLength(7)
    for (const [row, cells] of half.rows.entries()) {
      expect(cells).toHaveLength(26)
      expect(cells.every((cell) => weekdayOf(cell.date) === row)).toBe(true)
    }
    expect(half.rows[0][0].date).toBe('2026-06-28')
    expect(half.rows[6][25].date).toBe('2026-12-26')
  })

  it('G1: a step back is 182 days', () => {
    const latest = daysOf(halfOf([old], '2026-12-23'))
    for (const back of [1, 2, 5]) {
      expect(daysOf(halfOf([old], '2026-12-23', back))).toEqual(latest.map((date) => addDays(date, -182 * back)))
    }
  })

  it('G2: the heading on December 26, 2026 and one step back', () => {
    expect(halfOf([old], '2026-12-26').heading).toBe('July to December 2026')
    expect(halfOf([old], '2026-12-26', 1).heading).toBe('January to June 2026')
  })

  it('G2: the heading on January 2, 2027 and one step back', () => {
    expect(halfOf([old], '2027-01-02').heading).toBe('July 2026 to January 2027')
    expect(halfOf([old], '2027-01-02', 1).heading).toBe('January to July 2026')
  })

  it('G2: a session dated after today never changes it', () => {
    const sessions = [old, session('2027-01-01'), session('2027-01-20')]
    expect(halfOf(sessions, '2026-12-31').heading).toBe('July to December 2026')
    expect(halfOf([old], '2026-12-31').heading).toBe('July to December 2026')
  })

  it("G3: a month's name stands over the week with its 1st, and the other weeks have none", () => {
    const { months, rows } = halfOf([old], '2026-12-26')
    expect(months.map((month) => month.text)).toEqual(['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'])
    for (const { column, text: name } of months) {
      const first = rows.map((row) => row[column].date).filter((date) => dayOfMonth(date) === 1)
      expect(first.map((date) => STATS_WORDS.shortMonths[monthOf(date) - 1])).toEqual([name])
    }
  })

  it('G3: also while that day is still ahead', () => {
    // Monday, December 28, 2026: its week holds January 1.
    const { months, heading } = halfOf([old], '2026-12-28')
    expect(months.at(-1)).toEqual({ text: 'Jan', column: 25 })
    expect(heading).toBe('July to December 2026')
  })

  it('G4: every day up to today can be focused, and a day after it is blank', () => {
    const half = halfOf([old], '2026-12-23')
    expect(focusableDays(half)).toEqual(daysOf(half).filter((date) => date <= '2026-12-23'))
    expect(heatMapCell(half, '2026-12-24')).toEqual({ focusable: false, date: '2026-12-24', level: null })
    expect(half.lastDay).toBe('2026-12-23')
  })

  it('G4: a later day with a session has its shade, its name and its tooltip, and the days around it stay blank', () => {
    const half = halfOf([old, session('2026-12-25', 50)], '2026-12-23')
    expect(heatMapCell(half, '2026-12-25')).toEqual({
      focusable: true,
      date: '2026-12-25',
      level: 2,
      name: 'Friday, December 25, 2026, 50 minutes',
      tooltip: 'Dec 25, 50m',
    })
    expect(heatMapCell(half, '2026-12-24')?.focusable).toBe(false)
    expect(heatMapCell(half, '2026-12-26')?.focusable).toBe(false)
    expect(half.lastDay).toBe('2026-12-25')
  })

  it('G5: the shades go by whole minutes, rounded down', () => {
    const level = (count: number, extra = 0) => dayIn(halfOf([sessionOn('2026-12-22', { focusedSeconds: minutes(count, extra) })], '2026-12-23'), '2026-12-22').level
    expect(dayIn(halfOf([old], '2026-12-23'), '2026-12-22').level).toBe(0)
    expect([level(15), level(30), level(30, 59), level(31)]).toEqual([1, 1, 1, 2])
    expect([level(60), level(60, 59), level(61), level(120), level(120, 59), level(121)]).toEqual([2, 2, 3, 3, 3, 4])
  })

  it('G6: the tooltip is "Dec 4, 50m" or "Dec 5, no sessions", and the spoken name the whole day', () => {
    const half = halfOf([session('2026-12-04', 50)], '2026-12-23')
    expect(dayIn(half, '2026-12-04')).toMatchObject({ tooltip: 'Dec 4, 50m', name: 'Friday, December 4, 2026, 50 minutes' })
    expect(dayIn(half, '2026-12-05')).toMatchObject({ tooltip: 'Dec 5, no sessions', name: 'Saturday, December 5, 2026, no focus' })
  })

  it('G7: the grid starts on today, or on the last day of an earlier half year', () => {
    expect(halfOf([old], '2026-12-23').startDay).toBe('2026-12-23')
    expect(halfOf([old, session('2026-12-25')], '2026-12-23').startDay).toBe('2026-12-23')
    expect(halfOf([old], '2026-12-23', 1).startDay).toBe('2026-06-27')
    expect(weekdayOf('2026-06-27')).toBe(6)
  })

  it('G7: the keys move a day or a week, and stop at the ends', () => {
    const half = halfOf([old], '2026-12-23')
    expect(heatMapKey(half, '2026-12-23', 'ArrowUp')).toBe('2026-12-22')
    expect(heatMapKey(half, '2026-12-20', 'ArrowUp')).toBe('2026-12-19')
    expect(heatMapKey(half, '2026-12-19', 'ArrowDown')).toBe('2026-12-20')
    expect(heatMapKey(half, '2026-12-23', 'ArrowLeft')).toBe('2026-12-16')
    expect(heatMapKey(half, '2026-12-16', 'ArrowRight')).toBe('2026-12-23')
    // Off the grid, or onto a blank day: nothing.
    expect(heatMapKey(half, '2026-06-28', 'ArrowUp')).toBeNull()
    expect(heatMapKey(half, '2026-06-30', 'ArrowLeft')).toBeNull()
    expect(heatMapKey(half, '2026-12-23', 'ArrowDown')).toBeNull()
    expect(heatMapKey(half, '2026-12-17', 'ArrowRight')).toBeNull()
    expect(heatMapKey(half, '2026-12-23', 'Enter')).toBeNull()
  })

  it('G7: Home and End go to the first and the last day that can be focused, one dated ahead included', () => {
    const half = halfOf([old], '2026-12-23')
    expect(heatMapKey(half, '2026-10-14', 'Home')).toBe('2026-06-28')
    expect(heatMapKey(half, '2026-10-14', 'End')).toBe('2026-12-23')
    const ahead = halfOf([old, session('2026-12-24')], '2026-12-23')
    expect(heatMapKey(ahead, '2026-12-23', 'End')).toBe('2026-12-24')
    const back = halfOf([old], '2026-12-23', 1)
    expect(heatMapKey(back, '2026-06-27', 'Home')).toBe('2025-12-28')
    expect(heatMapKey(back, '2026-01-01', 'End')).toBe('2026-06-27')
  })

  it("G7, F1, F2: the grid's day is the one moved to, or the day it starts on once that one left the grid or went blank", () => {
    const half = halfOf([old, session('2026-12-25')], '2026-12-23')
    expect(historyDay(null, half)).toBe('2026-12-23')
    expect(historyDay('2026-10-14', half)).toBe('2026-10-14')
    expect(historyDay('2026-12-25', half)).toBe('2026-12-25')
    expect(historyDay('2026-12-25', halfOf([old], '2026-12-23'))).toBe('2026-12-23')
    // The oldest week leaves at the start of a Sunday.
    expect(historyDay('2026-07-01', halfOf([old], '2026-12-26'))).toBe('2026-07-01')
    expect(historyDay('2026-07-01', halfOf([old], '2026-12-27'))).toBe('2026-12-27')
    expect(historyDay('2026-01-01', halfOf([old], '2026-12-26', 1))).toBe('2026-01-01')
    expect(historyDay('2026-01-01', halfOf([old], '2026-12-27', 1))).toBe('2026-07-04')
  })
})

describe('the arrows (D-153, D-182)', () => {
  const today = '2026-12-23'
  // The latest half year starts on June 28, 2026.

  it('A1: they go back to the half year that holds the earliest session, and never past the current week', () => {
    const sessions = [session('2020-02-29'), session(today)]
    let half = halfOf(sessions, today)
    expect(arrowsOf(half).later.goesTo).toBeNull()
    let presses = 0
    for (let step = arrowsOf(half).earlier.goesTo; step !== null; step = arrowsOf(half).earlier.goesTo) {
      half = halfOf(sessions, today, step.back)
      presses += 1
    }
    expect(heatMapCell(half, '2020-02-29')?.focusable).toBe(true)
    expect(presses).toBe(13)
    for (let step = arrowsOf(half).later.goesTo; step !== null; step = arrowsOf(half).later.goesTo) {
      half = halfOf(sessions, today, step.back)
      presses -= 1
    }
    expect(presses).toBe(0)
    expect(half.startDay).toBe(today)
  })

  it('R7b G1: also when the sessions don’t come in order of date: storage gives them by ID', () => {
    const sessions = [session('2026-03-01'), session('2025-02-10'), session(today), session('2025-09-01')]
    for (const stored of [sessions, sessions.toReversed()]) {
      let half = halfOf(stored, today)
      for (let step = arrowsOf(half).earlier.goesTo; step !== null; step = arrowsOf(half).earlier.goesTo) {
        half = halfOf(stored, today, step.back)
      }
      expect(half.back).toBe(3)
      expect(heatMapCell(half, '2025-02-10')?.focusable).toBe(true)
    }
  })

  it('A1: one dated ahead gives no later half year', () => {
    const half = halfOf([session('2026-06-01'), session('2027-02-01')], today)
    expect(arrowsOf(half).later).toMatchObject({ goesTo: null, tooltip: 'This is the latest' })
  })

  it("A2: with no session before the grid's first day there are none, and one on that day is in the grid", () => {
    expect(halfOf(on(25, '2026-06-28', today), today).arrows).toBeNull()
    expect(dayIn(halfOf(on(25, '2026-06-28', today), today), '2026-06-28').level).toBe(1)
    expect(halfOf(on(25, '2026-06-27', today), today).arrows).not.toBeNull()
    expect(halfOf(on(25, '2026-12-25'), today).arrows).toBeNull()
  })

  it('A2: the same at each half year further back', () => {
    // One step back starts on December 28, 2025.
    expect(arrowsOf(halfOf(on(25, '2025-12-28', today), today, 1)).earlier.goesTo).toBeNull()
    expect(arrowsOf(halfOf(on(25, '2025-12-27', today), today, 1)).earlier.goesTo).toMatchObject({ back: 2 })
  })

  it('A3: their tooltips name the half year they go to, and at the ends say why not', () => {
    const sessions = on(25, '2025-11-01', today)
    const latest = arrowsOf(halfOf(sessions, today))
    expect(latest.earlier).toEqual({ name: 'Earlier', tooltip: 'January to June 2026', goesTo: { back: 1, spoken: 'January to June 2026' } })
    expect(latest.later).toEqual({ name: 'Later', tooltip: 'This is the latest', goesTo: null })
    const middle = arrowsOf(halfOf(sessions, today, 1))
    expect(middle.earlier.tooltip).toBe('July to December 2025')
    expect(middle.later.tooltip).toBe('July to December 2026')
    const oldest = arrowsOf(halfOf(sessions, today, 2))
    expect(oldest.earlier).toEqual({ name: 'Earlier', tooltip: 'No earlier sessions', goesTo: null })
    expect(oldest.later).toEqual({ name: 'Later', tooltip: 'January to June 2026', goesTo: { back: 1, spoken: 'January to June 2026' } })
  })

  it('A3: what a press reads out is the heading that shows after it', () => {
    const sessions = on(25, '2023-03-03', today)
    for (let back = 0; back < 7; back += 1) {
      const step = arrowsOf(halfOf(sessions, today, back)).earlier.goesTo
      expect(step?.spoken).toBe(halfOf(sessions, today, back + 1).heading)
    }
  })

  it('A5: an earlier half year counts back from the current week, so on a Sunday it moves on too', () => {
    const sessions = on(25, '2025-11-01', '2026-12-26')
    expect(daysOf(halfOf(sessions, '2026-12-27', 1))).toEqual(daysOf(halfOf(sessions, '2026-12-26', 1)).map((date) => addDays(date, 7)))
    expect(halfOf(sessions, '2026-12-26', 1).startDay).toBe('2026-06-27')
    expect(halfOf(sessions, '2026-12-27', 1).startDay).toBe('2026-07-04')
  })

  it('A5: when the last sessions of a half year go, the page shows the oldest half year there is', () => {
    const before = on(25, '2025-11-01', '2026-03-03', today)
    expect(halfOf(before, today, 2).heading).toBe('July to December 2025')
    const after = before.slice(1)
    expect(halfOf(after, today, 2)).toEqual(halfOf(after, today, 1))
    expect(arrowsOf(halfOf(after, today, 2)).earlier.goesTo).toBeNull()
    expect(halfOf(before.slice(2), today, 2)).toEqual(halfOf(before.slice(2), today, 0))
  })
})

describe('which sessions the numbers are worked out from (P1)', () => {
  const sessions = [...on(25, '2026-12-22', '2026-12-23'), session('2026-12-01', 90)]

  it('R7b P1: the ones from before while only names, notes and tags changed, also after all were read again', () => {
    expect(sessionsToCount(null, sessions)).toBe(sessions)
    expect(sessionsToCount(sessions, [sessions[0], { ...sessions[1], note: 'a letter' }, sessions[2]])).toBe(sessions)
    expect(sessionsToCount(sessions, structuredClone(sessions).map((one) => ({ ...one, taskName: 'Renamed', tagId: null })))).toBe(sessions)
  })

  it('R7b P1: the new ones when one was added, deleted, brought back or replaced, or can’t be read', () => {
    const fewer = sessions.slice(1)
    expect(sessionsToCount(sessions, fewer)).toBe(fewer)
    expect(sessionsToCount(fewer, sessions)).toBe(sessions)
    const replaced = [session('2026-12-22'), ...sessions.slice(1)]
    expect(sessionsToCount(sessions, replaced)).toBe(replaced)
    const [one] = sessions
    const paused = [{ ...one, stretches: [{ start: one.stretches[0].start, end: one.stretches[0].start }, ...one.stretches] }, ...sessions.slice(1)]
    expect(sessionsToCount(sessions, paused)).toBe(paused)
    expect(sessionsToCount(sessions, null)).toBeNull()
    expect(sessionsToCount(null, null)).toBeNull()
  })
})

describe('where the page is (D-182, D-183)', () => {
  it('R7b G2, A3: each visit starts at the latest half year, a press on History in the sidebar while it shows too', () => {
    const opened = historyPlace(null, 'first')
    expect(opened).toEqual({ visit: 'first', back: 0, presses: 0 })
    const earlier = { ...opened, back: 2, presses: 2 }
    // Nothing moves it while you stay.
    expect(historyPlace(earlier, 'first')).toBe(earlier)
    expect(historyPlace(earlier, 'pressed')).toEqual({ visit: 'pressed', back: 0, presses: 0 })
  })

  it('R7b H1: the list starts with the newest day at the latest, and with the last day of an earlier one', () => {
    const sessions = [session('2026-12-24'), session('2026-12-23'), session('2025-09-01')]
    expect(halfOf(sessions, '2026-12-23')).toMatchObject({ back: 0, newest: null })
    expect(halfOf(sessions, '2026-12-23', 1)).toMatchObject({ back: 1, newest: '2026-06-27' })
    // No session is that far back: the oldest there is.
    expect(halfOf(sessions, '2026-12-23', 9)).toMatchObject({ back: 2, newest: '2025-12-27' })
  })
})

describe("the year's line (D-153, D-182)", () => {
  it('Y1: has the time and the sessions of the calendar year the grid ends in', () => {
    // January 5 is in the year and not in the half year shown.
    const sessions = [...on(60, '2026-01-05', '2026-12-21', '2026-12-22', '2026-12-23'), session('2025-12-31', 600)]
    expect(yearOfPage(sessions, '2026-12-23')).toBe('4h in 4 sessions this year. 3 days is your longest streak.')
    expect(strongOnes(halfOf(sessions, '2026-12-23').yearLine)).toEqual(['4h', '4 sessions', '3 days'])
  })

  it("Y1: goes by today's year at the latest, not by the Saturday that ends the week", () => {
    const sessions = on(60, '2026-12-28', '2026-12-29')
    // Tuesday, December 29, 2026: the week ends on January 2, 2027.
    expect(yearOf(weekEnd('2026-12-29'))).toBe(2027)
    expect(yearOfPage(sessions, '2026-12-29')).toBe('2h in 2 sessions this year. 2 days is your longest streak.')
  })

  it('Y1, Y2: goes by the last Saturday of an earlier half year', () => {
    const sessions = on(60, '2024-05-05', '2025-03-03', '2025-08-08', '2026-12-23')
    expect(yearOfPage(sessions, '2026-12-23', 1)).toBe('1h in 1 session this year. 1 day is your longest streak.')
    expect(yearOfPage(sessions, '2026-12-23', 2)).toBe('2h in 2 sessions in 2025. 1 day is your longest streak.')
    expect(yearOfPage(sessions, '2026-12-23', 4)).toBe('1h in 1 session in 2024. 1 day is your longest streak.')
  })

  it('Y1, Y2: on January 2, 2027 this year, and one step back "in 2026"', () => {
    const sessions = [...on(60, '2026-02-02', '2026-12-30'), session('2027-01-01', 25)]
    expect(yearOfPage(sessions, '2027-01-02')).toBe('25m in 1 session this year. 1 day is your longest streak.')
    expect(yearOfPage(sessions, '2027-01-02', 1)).toBe('2h in 2 sessions in 2026. 1 day is your longest streak.')
  })

  it('Y3: a year with no sessions has its own words, then the longest streak', () => {
    const sessions = on(60, '2024-05-05', '2024-05-06')
    expect(yearOfPage(sessions, '2026-12-23')).toBe('Nothing yet this year. 2 days is your longest streak.')
    expect(yearOfPage(sessions, '2026-12-23', 2)).toBe('Nothing in 2025. 2 days is your longest streak.')
    expect(strongOnes(halfOf(sessions, '2026-12-23').yearLine)).toEqual(['Nothing yet', '2 days'])
  })

  it('Y4: overlapping time counts once, and each session counts once', () => {
    const start = '2026-12-22T15:00:00.000Z'
    const sessions = [
      sessionOn('2026-12-22', { start, focusedSeconds: minutes(60) }),
      sessionOn('2026-12-22', { start: '2026-12-22T15:30:00.000Z', focusedSeconds: minutes(60) }),
      sessionOn('2026-12-22', { start, focusedSeconds: minutes(60) }),
    ]
    expect(yearOfPage(sessions, '2026-12-23')).toBe('1h 30m in 3 sessions this year. 1 day is your longest streak.')
  })

  it('Y4: the longest streak is the longest ever, on every half year', () => {
    const sessions = on(60, '2024-05-05', '2024-05-06', '2024-05-07', '2025-08-08', '2026-12-22', '2026-12-23')
    for (const back of [0, 1, 2, 3, 4, 5]) {
      expect(yearOfPage(sessions, '2026-12-23', back)).toMatch(/\. 3 days is your longest streak\.$/)
    }
  })

  it('Y5: "1 session" and "1 day"', () => {
    expect(yearOfPage(on(25, '2026-12-23'), '2026-12-23')).toBe('25m in 1 session this year. 1 day is your longest streak.')
  })

  it('V1: the time is heard in words', () => {
    expect(spoken(halfOf(on(95, '2026-12-22', '2026-12-23'), '2026-12-23').yearLine)).toBe('3 hours 10 minutes in 2 sessions this year. 2 days is your longest streak.')
  })
})

describe('the arrows leave the rest alone (A4)', () => {
  it('A4: the sentence and the bars come from the sessions and the date alone', () => {
    const sessions = on(60, '2025-03-03', '2026-12-22', '2026-12-23')
    const numbers = numbersOf(sessions, '2026-12-23')
    const before = JSON.stringify([numbers.weekSeconds, numbers.streak, numbers.bars])
    historyHalf(numbers, '2026-12-23', 1)
    historyHalf(numbers, '2026-12-23', 3)
    expect(JSON.stringify([numbers.weekSeconds, numbers.streak, numbers.bars])).toBe(before)
  })
})

describe('before the first session (handoff 4.13)', () => {
  it('P2: there are no numbers at all', () => {
    expect(historyNumbers([], '2026-12-23')).toBeNull()
    expect(HISTORY_WORDS.empty).toBe('Sessions of 15 minutes or more show up here.')
  })
})

describe('a session dated after today (D-181)', () => {
  it("Monday, December 21, with one dated Tuesday: a square, End goes to it, and it counts in the week, the year and as today for the streak, but has no bar", () => {
    const today = '2026-12-21'
    const sessions = [session('2026-12-20', 30), session('2026-12-22', 50)]
    const half = halfOf(sessions, today)
    expect(dayIn(half, '2026-12-22')).toMatchObject({ level: 2, name: 'Tuesday, December 22, 2026, 50 minutes', tooltip: 'Dec 22, 50m' })
    expect(heatMapKey(half, today, 'End')).toBe('2026-12-22')
    expect(['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'].map((date) => heatMapCell(half, date)?.focusable)).toEqual([false, false, false, false])
    expect(sentenceOf(sessions, today)).toBe('1h 20m this week, and 2 days in a row.')
    expect(text(half.yearLine)).toBe('1h 20m in 2 sessions this year. 2 days is your longest streak.')
    expect(numbersOf(sessions, today).bars.map((bar) => bar.date)).not.toContain('2026-12-22')
    expect(numbersOf(sessions, today).bars.at(-1)).toMatchObject({ date: today, isEmpty: true })
  })

  it('nothing finished today and the latest other session yesterday: no reminder', () => {
    const sessions = on(30, '2026-12-19', '2026-12-20', '2026-12-22')
    expect(sentenceOf(sessions, '2026-12-21')).toBe('1h this week, and 3 days in a row.')
  })

  it.each([
    ['Saturday', '2026-12-26'],
    ['Friday', '2026-12-25'],
  ])('%s with one dated Sunday: not in this week, no square, and at the start of Sunday the grid moves on to it', (_, today) => {
    const sessions = [session('2026-12-22', 30), session('2026-12-27', 50)]
    const half = halfOf(sessions, today)
    expect(numbersOf(sessions, today).weekSeconds).toBe(minutes(30))
    expect(heatMapCell(half, '2026-12-27')).toBeNull()
    expect(half.lastDay).toBe(today)
    const sunday = halfOf(sessions, '2026-12-27')
    expect(dayIn(sunday, '2026-12-27').tooltip).toBe('Dec 27, 50m')
    expect(sunday.rows[0][25].date).toBe('2026-12-27')
    expect(numbersOf(sessions, '2026-12-27').weekSeconds).toBe(minutes(50))
  })

  it("three weeks ahead: only in the year's line if its date is in that year, and not in the current streak", () => {
    const today = '2026-11-23'
    const without = on(30, '2026-11-22', '2026-11-23')
    const sessions = [...without, session('2026-12-14', 50)]
    expect(heatMapCell(halfOf(sessions, today), '2026-12-14')).toBeNull()
    expect(halfOf(sessions, today).rows).toEqual(halfOf(without, today).rows)
    expect(sentenceOf(sessions, today)).toBe(sentenceOf(without, today))
    expect(yearOfPage(sessions, today)).toBe('1h 50m in 3 sessions this year. 2 days is your longest streak.')
    const nextYear = [...on(30, '2026-12-22', '2026-12-23'), session('2027-01-13', 50)]
    expect(yearOfPage(nextYear, '2026-12-23')).toBe('1h in 2 sessions this year. 2 days is your longest streak.')
  })

  it('December 31 with one dated January 1: a square, in this week, and the heading and the year stay on 2026 until midnight', () => {
    // Thursday, December 31, 2026.
    const sessions = [session('2026-12-30', 30), session('2026-12-31', 60), session('2027-01-01', 50)]
    const before = halfOf(sessions, '2026-12-31')
    expect(dayIn(before, '2027-01-01')).toMatchObject({ name: 'Friday, January 1, 2027, 50 minutes', tooltip: 'Jan 1, 50m' })
    expect(before.lastDay).toBe('2027-01-01')
    expect(sentenceOf(sessions, '2026-12-31')).toBe('2h 20m this week, and 2 days in a row.')
    expect(before.heading).toBe('July to December 2026')
    expect(text(before.yearLine)).toBe('1h 30m in 2 sessions this year. 3 days is your longest streak.')
    expect(before.months.at(-1)).toEqual({ text: 'Jan', column: 25 })

    const after = halfOf(sessions, '2027-01-01')
    expect(after.heading).toBe('July 2026 to January 2027')
    expect(text(after.yearLine)).toBe('50m in 1 session this year. 3 days is your longest streak.')
    expect(daysOf(after)).toEqual(daysOf(before))
  })

  it('December 31 without one: after midnight there is nothing yet this year', () => {
    const sessions = on(60, '2026-12-30', '2026-12-31')
    expect(yearOfPage(sessions, '2026-12-31')).toBe('2h in 2 sessions this year. 2 days is your longest streak.')
    expect(halfOf(sessions, '2027-01-01').heading).toBe('July 2026 to January 2027')
    expect(yearOfPage(sessions, '2027-01-01')).toBe('Nothing yet this year. 2 days is your longest streak.')
  })
})

describe("each square's own key (V7)", () => {
  it('V7: a press on an arrow keeps every square in its place', () => {
    const latest = halfOf([session('2020-01-01')], '2026-12-23')
    const earlier = halfOf([session('2020-01-01')], '2026-12-23', 1)
    expect(earlier.rows.map((row) => row.map((cell) => historySquare(cell.date)))).toEqual(latest.rows.map((row) => row.map((cell) => historySquare(cell.date))))
  })

  it('V7: no two squares of a grid share one', () => {
    const squares = daysOf(halfOf([session('2020-01-01')], '2026-12-23')).map(historySquare)
    expect(new Set(squares).size).toBe(HALF_YEAR_DAYS)
    expect(Math.min(...squares)).toBe(0)
    expect(Math.max(...squares)).toBe(HALF_YEAR_DAYS - 1)
  })

  it('V7: on a Sunday every day still in the grid keeps its square, and only the oldest week turns into the new one', () => {
    const saturday = daysOf(halfOf([session('2020-01-01')], '2026-12-26'))
    const sunday = daysOf(halfOf([session('2020-01-01')], '2026-12-27'))
    expect(sunday.slice(0, -7)).toEqual(saturday.slice(7))
    expect(sunday.slice(-7).map(historySquare)).toEqual(saturday.slice(0, 7).map(historySquare))
  })

  it('V7: also before 1970', () => {
    expect(historySquare('1969-12-31')).toBe(HALF_YEAR_DAYS - 1)
    expect(historySquare('1970-01-01')).toBe(0)
  })
})

describe('every day of 2026 to 2029 as today', () => {
  it.each([
    [2026, 365],
    [2027, 365],
    [2028, 366],
    [2029, 365],
  ])('G1, G2, G3: in %i 26 columns, 182 days in a row, today in the last column, and the months of the heading', (year, daysInYear) => {
    const sessions = [session('2020-02-29')]
    let days = 0
    for (let today = `${year}-01-01`; today <= `${year}-12-31`; today = addDays(today, 1)) {
      const half = halfOf(sessions, today)
      expect(half.rows.map((row) => row.length)).toEqual([26, 26, 26, 26, 26, 26, 26])
      const shown = daysOf(half)
      expect(shown).toEqual(Array.from({ length: 182 }, (_, index) => addDays(shown[0], index)))
      expect(half.rows[weekdayOf(today)][25].date).toBe(today)
      expect(shown[181]).toBe(weekEnd(today))
      expect(half.lastDay).toBe(today)

      // The heading, spelled out: the month of the first week's Saturday, to today's.
      const from = shown[6]
      const month = (date: string): string => STATS_WORDS.months[monthOf(date) - 1]
      const names = yearOf(from) === yearOf(today) ? `${month(from)} to ${month(today)} ${yearOf(today)}` : `${month(from)} ${yearOf(from)} to ${month(today)} ${yearOf(today)}`
      expect(half.heading).toBe(names)

      // One step back ends the day before the latest starts.
      const back = halfOf(sessions, today, 1)
      expect(back.lastDay).toBe(addDays(shown[0], -1))
      expect(back.lastDay).toBe(back.startDay)
      expect(weekStart(back.rows[0][0].date)).toBe(addDays(shown[0], -182))
      expect(back.heading.endsWith(`${month(back.startDay)} ${yearOf(back.startDay)}`)).toBe(true)

      // Every 1st in the grid has its name, over its own week.
      expect(half.months.map((entry) => entry.text)).toEqual(shown.filter((date) => dayOfMonth(date) === 1).map((date) => STATS_WORDS.shortMonths[monthOf(date) - 1]))
      days += 1
    }
    expect(days).toBe(daysInYear)
  })
})
