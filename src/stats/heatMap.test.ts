import { describe, expect, it } from 'vitest'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { addDays } from './dates.ts'
import { dayTotals } from './dayTotals.ts'
import { type HeatCell, heatLevel, heatMapGrid, heatMapYears } from './heatMap.ts'

const cellOn = (cells: readonly HeatCell[], date: string): HeatCell | undefined => cells.find((cell) => cell.date === date)

describe('heat map grid (spec 5, D-123)', () => {
  it('2026: 53 columns from Sunday, December 28, 2025 to Saturday, January 2, 2027; January 1 is a Thursday', () => {
    const grid = heatMapGrid(2026, dayTotals([]), '2026-12-19')

    expect(grid.year).toBe(2026)
    expect(grid.weeks).toHaveLength(53)
    expect(grid.weeks.every((week) => week.length === 7)).toBe(true)
    expect(grid.weeks[0][0]).toEqual({ kind: 'outside', date: '2025-12-28' })
    expect(grid.weeks[0].slice(0, 4).map((cell) => cell.kind)).toEqual(['outside', 'outside', 'outside', 'outside'])
    expect(grid.weeks[0][4]).toMatchObject({ kind: 'day', date: '2026-01-01' })
    expect(grid.weeks[52][4]).toMatchObject({ kind: 'future', date: '2026-12-31' })
    expect(grid.weeks[52].slice(5).map((cell) => cell.kind)).toEqual(['outside', 'outside'])
    expect(grid.weeks[52][6].date).toBe('2027-01-02')
  })

  it('2028 (a leap year starting on a Saturday): 54 columns, February 29 included', () => {
    const grid = heatMapGrid(2028, dayTotals([]), '2028-12-31')
    const cells = grid.weeks.flat()

    expect(grid.weeks).toHaveLength(54)
    expect(grid.weeks[0][0].date).toBe('2027-12-26')
    expect(grid.weeks[0][6]).toMatchObject({ kind: 'day', date: '2028-01-01' })
    expect(grid.weeks[53][0]).toMatchObject({ kind: 'day', date: '2028-12-31' })
    expect(grid.weeks[53][6]).toEqual({ kind: 'outside', date: '2029-01-06' })
    expect(cells.filter((cell) => cell.kind !== 'outside')).toHaveLength(366)
    expect(cellOn(cells, '2028-02-29')).toMatchObject({ kind: 'day' })
  })

  it('holds every date once, in order, Sunday to Saturday down each column', () => {
    for (const year of [2025, 2026, 2027, 2028, 2032]) {
      const cells = heatMapGrid(year, dayTotals([]), '2040-01-01').weeks.flat()
      cells.forEach((cell, index) => {
        expect(cell.date).toBe(addDays(cells[0].date, index))
      })
      expect(cells.filter((cell) => cell.kind === 'day')).toHaveLength(year % 4 === 0 ? 366 : 365)
    }
  })

  it('blanks days after today unless a session is dated on one; days up to today are days, with or without focus', () => {
    const totals = dayTotals([sessionOn('2026-12-19'), sessionOn('2026-12-24', { focusedSeconds: minutes(45) })])
    const cells = heatMapGrid(2026, totals, '2026-12-19').weeks.flat()

    expect(cellOn(cells, '2026-12-18')).toEqual({ kind: 'day', date: '2026-12-18', seconds: 0, minutes: 0, level: 0 })
    expect(cellOn(cells, '2026-12-19')).toEqual({ kind: 'day', date: '2026-12-19', seconds: minutes(25), minutes: 25, level: 1 })
    expect(cellOn(cells, '2026-12-20')).toEqual({ kind: 'future', date: '2026-12-20' })
    expect(cellOn(cells, '2026-12-24')).toEqual({ kind: 'day', date: '2026-12-24', seconds: minutes(45), minutes: 45, level: 2 })
    expect(cells.filter((cell) => cell.kind === 'future')).toHaveLength(11)
  })

  it('places each month label at the column whose week holds the 1st', () => {
    const grid = heatMapGrid(2026, dayTotals([]), '2026-12-19')

    expect(grid.monthColumns).toEqual([
      { month: 1, column: 0 },
      { month: 2, column: 5 },
      { month: 3, column: 9 },
      { month: 4, column: 13 },
      { month: 5, column: 17 },
      { month: 6, column: 22 },
      { month: 7, column: 26 },
      { month: 8, column: 30 },
      { month: 9, column: 35 },
      { month: 10, column: 39 },
      { month: 11, column: 44 },
      { month: 12, column: 48 },
    ])
    for (const { month, column } of grid.monthColumns) {
      expect(grid.weeks[column].map((cell) => cell.date)).toContain(`2026-${String(month).padStart(2, '0')}-01`)
    }
    expect(heatMapGrid(2028, dayTotals([]), '2028-12-31').monthColumns[2]).toEqual({ month: 3, column: 9 })
  })

  it('counts overlap once per day, as the totals do', () => {
    const a = sessionOn('2026-12-19', { start: '2026-12-19T15:00:00.000Z', focusedSeconds: minutes(50) })
    const b = sessionOn('2026-12-19', { start: '2026-12-19T15:30:00.000Z', focusedSeconds: minutes(50) })

    expect(cellOn(heatMapGrid(2026, dayTotals([a, b]), '2026-12-19').weeks.flat(), '2026-12-19')).toMatchObject({ minutes: 80, level: 3 })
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
    const cases: [number, number, number][] = [
      [minutes(30, 59), 30, 1],
      [minutes(31), 31, 2],
      [minutes(60, 59), 60, 2],
      [minutes(61), 61, 3],
      [minutes(120, 59), 120, 3],
      [minutes(121), 121, 4],
    ]
    for (const [seconds, wholeMinutes, level] of cases) {
      const totals = dayTotals([sessionOn('2026-12-19', { focusedSeconds: seconds })])
      expect(cellOn(heatMapGrid(2026, totals, '2026-12-19').weeks.flat(), '2026-12-19')).toEqual({
        kind: 'day',
        date: '2026-12-19',
        seconds,
        minutes: wholeMinutes,
        level,
      })
    }
  })
})

describe('heat map years (D-123)', () => {
  it('runs from the earliest session year to this year', () => {
    expect(heatMapYears(['2025-03-01', '2024-12-31', '2026-01-01'], '2026-12-19')).toEqual([2024, 2025, 2026])
  })

  it('is this year alone with no sessions', () => {
    expect(heatMapYears([], '2026-12-19')).toEqual([2026])
  })

  it('reaches a later year if a session is dated in one, and always includes this year', () => {
    // 23:55 in Toronto on December 31 is already January 1 in Tokyo.
    expect(heatMapYears(['2026-06-01', '2027-01-01'], '2026-12-31')).toEqual([2026, 2027])
    expect(heatMapYears(['2027-01-01'], '2026-12-31')).toEqual([2026, 2027])
  })

  it('covers a year with no sessions between two that have some', () => {
    expect(heatMapYears(['2023-05-05'], '2026-01-01')).toEqual([2023, 2024, 2025, 2026])
  })
})
