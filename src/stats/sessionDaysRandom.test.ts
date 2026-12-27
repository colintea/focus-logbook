import { describe, expect, it } from 'vitest'
import { minutes, sessionOn } from '../testing/sessions.ts'
import type { SessionRecord } from '../timer/session.ts'
import { addDays, daysBetween, yearOf } from './dates.ts'
import { heatMapCell } from './heatGrid.ts'
import { historyHalf, historyNumbers } from './history.ts'
import { type SessionDays, sessionDays, withNextMonth } from './sessionDays.ts'
import { formatTotal } from './today.ts'

// What matters most in slice R7b: every session is in the list once. Random
// sessions, from a fixed seed so a failure comes back the same: overlaps, gaps
// of months, days up to 3 after today, several years, and time zones that make
// the clock and the real moment disagree. Each list is loaded month by month to
// its end, on every half year.

const SETS = 300

/** mulberry32: a small random number generator with a seed. */
function randomFrom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
  }
}

const ZONES = [
  { timeZone: 'America/Toronto', utcOffsetMinutes: -300 },
  { timeZone: 'America/Los_Angeles', utcOffsetMinutes: -480 },
  { timeZone: 'Asia/Tokyo', utcOffsetMinutes: 540 },
] as const

interface RandomSet {
  readonly today: string
  readonly sessions: readonly SessionRecord[]
}

function randomSet(seed: number): RandomSet {
  const random = randomFrom(seed)
  const whole = (from: number, to: number): number => from + Math.floor(random() * (to - from + 1))
  const today = addDays('2026-01-01', whole(0, 1460))
  const dates: string[] = []
  for (let index = whole(0, 12); index > 0; index -= 1) {
    dates.push(addDays(today, whole(-9, 3)))
  }
  // Runs of days with months between them.
  let back = 0
  for (let run = whole(1, 6); run > 0; run -= 1) {
    back += whole(0, 1) === 0 ? whole(1, 20) : whole(30, 400)
    for (let day = whole(1, 12); day > 0; day -= 1) {
      for (let many = whole(1, 3); many > 0; many -= 1) {
        dates.push(addDays(today, -back))
      }
      back += whole(1, 4)
    }
  }
  const pad = (value: number): string => String(value).padStart(2, '0')
  const sessions = dates.map((date) =>
    // Within a few hours of one another, so many on the same date overlap.
    sessionOn(date, { start: `${date}T${pad(whole(13, 18))}:${pad(whole(0, 59))}:${pad(whole(0, 59))}.000Z`, focusedSeconds: minutes(whole(15, 90), whole(0, 59)), ...ZONES[whole(0, 2)] }),
  )
  // As storage gives them: by ID, which says nothing about when they were.
  return { today, sessions: sessions.map((session) => ({ session, order: random() })).sort((a, b) => a.order - b.order).map(({ session }) => session) }
}

interface Seen {
  halves: number
  months: number
  overlaps: number
  ahead: number
  gaps: number
  travel: number
  years: number
}

/** Checks every half year of one set, loaded to the end. */
function check({ today, sessions }: RandomSet, seen: Seen): void {
  const numbers = historyNumbers(sessions, today)
  if (numbers === null) {
    throw new Error('No numbers')
  }
  /** The grid's number for a day: from the tooltip of its square, in whichever half year has it. */
  const inGrid = new Map<string, string>()
  const lists: { readonly back: number; readonly newest: string | null; readonly list: SessionDays }[] = []
  for (let back = 0; ; back += 1) {
    const half = historyHalf(numbers, today, back)
    for (const cell of half.rows.flat()) {
      const day = heatMapCell(half, cell.date)
      if (day?.focusable === true) {
        inGrid.set(cell.date, day.tooltip.split(', ')[1])
      }
    }
    let list = sessionDays(null, { sessions, held: null, today, tags: [], lastReadTags: [], locale: 'en-US', totals: numbers.totals, place: half.back, newest: half.newest })
    while (list.older !== null) {
      const next = withNextMonth(list)
      const added = next.days.slice(list.days.length)
      expect(added.length).toBeGreaterThan(0)
      expect(daysBetween(added[added.length - 1].date, added[0].date)).toBeLessThan(30)
      expect(next.days.slice(0, list.days.length)).toEqual(list.days)
      list = next
      seen.months += 1
    }
    lists.push({ back, newest: half.newest, list })
    seen.halves += 1
    if (half.arrows === null || half.arrows.earlier.goesTo === null) {
      break
    }
  }

  const byId = new Map(sessions.map((session) => [session.id, session]))
  for (const { back, newest, list } of lists) {
    const ids = list.days.flatMap((day) => day.rows.map((row) => row.id))
    const expected = sessions.filter((session) => back === 0 || (newest !== null && session.localDate <= newest)).map((session) => session.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect([...ids].sort()).toEqual([...expected].sort())
    const days = list.days.map((day) => day.date)
    expect(days).toEqual([...new Set(days)].sort().reverse())
    for (const day of list.days) {
      const rows = day.rows.map((row) => byId.get(row.id))
      expect(rows.every((session) => session?.localDate === day.date)).toBe(true)
      const moments = rows.map((session) => Date.parse(session?.startedAt ?? ''))
      expect(moments).toEqual([...moments].sort((a, b) => b - a))
      // A session in a later week has its square once that week starts.
      const grid = inGrid.get(day.date)
      expect(grid === undefined ? day.date > today : day.total?.text === grid).toBe(true)
      const added = rows.reduce((sum, session) => sum + (session?.focusedSeconds ?? 0), 0)
      seen.overlaps += day.total?.text === formatTotal(added) ? 0 : 1
      const shown = rows.map((session) => Date.parse(session?.startedAt ?? '') + (session?.utcOffsetMinutes ?? 0) * 60_000)
      seen.travel += shown.every((time, index) => index === 0 || time <= shown[index - 1]) ? 0 : 1
    }
    seen.ahead += days.some((date) => date > today) ? 1 : 0
    seen.gaps += days.some((date, index) => index > 0 && daysBetween(date, days[index - 1]) > 60) ? 1 : 0
    seen.years += new Set(days.map(yearOf)).size >= 3 ? 1 : 0
  }
}

describe("History's list, month by month to the end", () => {
  it(`D1, D3, M1, M3, H1, H2: every session there once, in order, with the grid's number for each day, in ${SETS} random sets on every half year`, () => {
    const seen: Seen = { halves: 0, months: 0, overlaps: 0, ahead: 0, gaps: 0, travel: 0, years: 0 }
    for (let seed = 1; seed <= SETS; seed += 1) {
      const set = randomSet(seed)
      try {
        check(set, seen)
      } catch (error) {
        throw new Error(`Set ${seed}, today ${set.today}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
      }
    }
    expect(seen.halves).toBeGreaterThan(SETS)
    // The sets have what they are for.
    for (const [what, count] of Object.entries(seen)) {
      expect(count, what).toBeGreaterThanOrEqual(20)
    }
  }, 60_000)
})
