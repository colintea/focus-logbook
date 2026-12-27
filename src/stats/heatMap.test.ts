import { describe, expect, it } from 'vitest'
import { minutes, sessionOn } from '../testing/sessions.ts'
import type { SessionRecord } from '../timer/session.ts'
import { addDays } from './dates.ts'
import type { HeatCellView } from './heatGrid.ts'
import { heatLevel } from './heatMap.ts'
import { historyHalf, historyNumbers } from './history.ts'

// The shades (D-124), and the rules every grid of days keeps, on the grid
// there is now: History's half year. Its own shape is in history.test.ts.

/** The grid's days on `today`, week by week. */
function daysOn(today: string, sessions: readonly SessionRecord[], back = 0): readonly HeatCellView[] {
  const numbers = historyNumbers(sessions, today)
  if (numbers === null) {
    throw new Error('Expected a session.')
  }
  const { rows } = historyHalf(numbers, today, back)
  return rows[0].flatMap((_, week) => rows.map((row) => row[week]))
}

const dayOn = (cells: readonly HeatCellView[], date: string): HeatCellView | undefined => cells.find((cell) => cell.date === date)

describe('a grid of days (spec 5, D-123)', () => {
  it('holds every date once, in order, Sunday to Saturday down each column, a leap day and both ends of a year included', () => {
    for (const today of ['2026-12-19', '2027-01-02', '2028-02-29', '2028-12-31', '2032-03-01']) {
      const cells = daysOn(today, [sessionOn('2026-01-01')], 1)
      const latest = daysOn(today, [sessionOn(today)])
      for (const days of [cells, latest]) {
        expect(days.map((cell) => cell.date)).toEqual(days.map((_, index) => addDays(days[0].date, index)))
      }
      expect(dayOn(latest, today)?.focusable).toBe(true)
    }
    expect(dayOn(daysOn('2028-02-29', [sessionOn('2028-02-29')]), '2028-02-29')).toMatchObject({ focusable: true, level: 1 })
  })

  it('blanks days after today unless a session is dated on one; days up to today are days, with or without focus', () => {
    // Thursday, December 17: the week it ends with has two more days.
    const cells = daysOn('2026-12-17', [sessionOn('2026-12-17'), sessionOn('2026-12-19', { focusedSeconds: minutes(45) })])

    expect(dayOn(cells, '2026-12-16')).toMatchObject({ focusable: true, level: 0 })
    expect(dayOn(cells, '2026-12-17')).toMatchObject({ focusable: true, level: 1 })
    expect(dayOn(cells, '2026-12-18')).toEqual({ focusable: false, date: '2026-12-18', level: null })
    expect(dayOn(cells, '2026-12-19')).toMatchObject({ focusable: true, level: 2 })
  })

  it('counts overlap once per day, as the totals do', () => {
    const a = sessionOn('2026-12-19', { start: '2026-12-19T15:00:00.000Z', focusedSeconds: minutes(50) })
    const b = sessionOn('2026-12-19', { start: '2026-12-19T15:30:00.000Z', focusedSeconds: minutes(50) })

    // 80 minutes, not 100. With b from 15:10 it is 60, and a shade lighter.
    expect(dayOn(daysOn('2026-12-19', [a, b]), '2026-12-19')).toMatchObject({ level: 3, tooltip: 'Dec 19, 1h 20m' })
    const closer = sessionOn('2026-12-19', { start: '2026-12-19T15:10:00.000Z', focusedSeconds: minutes(50) })
    expect(dayOn(daysOn('2026-12-19', [a, closer]), '2026-12-19')).toMatchObject({ level: 2, tooltip: 'Dec 19, 1h' })
  })
})

describe('heat map shading (D-124)', () => {
  it.each([
    [0, 0],
    [1, 1],
    [15, 1],
    [30, 1],
    [31, 2],
    [60, 2],
    [61, 3],
    [120, 3],
    [121, 4],
    [600, 4],
  ])('%i whole minutes is level %i', (wholeMinutes, level) => {
    expect(heatLevel(wholeMinutes)).toBe(level)
  })

  it('shades from whole minutes rounded down: 30 min 59 s is level 1, as its tooltip says 30m', () => {
    const cases: [number, string, number][] = [
      [minutes(30, 59), '30m', 1],
      [minutes(31), '31m', 2],
      [minutes(60, 59), '1h', 2],
      [minutes(61), '1h 1m', 3],
      [minutes(120, 59), '2h', 3],
      [minutes(121), '2h 1m', 4],
    ]
    for (const [seconds, shown, level] of cases) {
      expect(dayOn(daysOn('2026-12-19', [sessionOn('2026-12-19', { focusedSeconds: seconds })]), '2026-12-19')).toMatchObject({ level, tooltip: `Dec 19, ${shown}` })
    }
  })
})
