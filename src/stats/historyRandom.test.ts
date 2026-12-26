import { describe, expect, it } from 'vitest'
import type { SessionRecord } from '../timer/session.ts'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { addDays, weekdayOf, yearEnd, yearOf } from './dates.ts'
import { ALL_TAGS } from './filter.ts'
import { heatMapCell } from './heatGrid.ts'
import { heatMapView } from './heatMapView.ts'
import { type HistoryBar, historyHalf, historyNumbers, historySentence, type LinePart } from './history.ts'
import { statsPageView } from './statsPage.ts'

// What matters most in slice R7a: every number of the new History is the one
// the old Stats page gives for the same sessions, on all tags. Random
// sessions, from a fixed seed so a failure comes back the same: overlaps, one
// to four years, leap days, both ends of a year and of a week, and dates up to
// 3 days after today. A tag's page keeps the old page until slice R8, and this
// file goes with it.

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

interface RandomSet {
  readonly today: string
  readonly sessions: readonly SessionRecord[]
}

/** Todays worth having in every run: the ends of years, weeks and February, and the days clocks change. */
const SPECIAL_DAYS = ['2026-12-31', '2027-01-01', '2028-01-01', '2028-02-29', '2028-03-01', '2028-12-31', '2026-03-08', '2026-11-01', '2026-12-26', '2026-12-27']

function randomSet(seed: number): RandomSet {
  const random = randomFrom(seed)
  const whole = (from: number, to: number): number => from + Math.floor(random() * (to - from + 1))
  const today = random() < 0.4 ? SPECIAL_DAYS[whole(0, SPECIAL_DAYS.length - 1)] : addDays('2026-01-01', whole(0, 1460))
  // One in ten has nothing for over a year, so today's year is empty.
  const quietFor = random() < 0.1 ? 370 : 0
  const longAgo = quietFor + [10, 200, 500, 1400][whole(0, 3)]
  const dates: string[] = []
  // Some near today, so weeks and streaks have something, and some anywhere.
  const near = quietFor > 0 ? 0 : whole(0, 14)
  for (let index = 0; index < near; index += 1) {
    dates.push(addDays(today, whole(-9, 3)))
  }
  const anywhere = whole(near === 0 ? 1 : 0, 60)
  for (let index = 0; index < anywhere; index += 1) {
    dates.push(addDays(today, -whole(quietFor, longAgo)))
  }
  if (quietFor === 0 && random() < 0.2) {
    dates.push('2024-02-29')
  }
  const sessions = dates.map((date) => {
    const pad = (value: number): string => String(value).padStart(2, '0')
    // Within a few hours of one another, so many on the same date overlap.
    const start = `${date}T${pad(whole(13, 18))}:${pad(whole(0, 59))}:${pad(whole(0, 59))}.000Z`
    const first = minutes(whole(15, 90), whole(0, 59))
    if (random() < 0.3) {
      const pause = whole(1, 1800)
      return sessionOn(date, { start, stretches: [[0, first], [first + pause, first + pause + whole(1, 3600)]] })
    }
    return sessionOn(date, { start, focusedSeconds: first })
  })
  return { today, sessions }
}

const text = (parts: readonly LinePart[]): string => parts.map((part) => part.text).join('')
const spoken = (parts: readonly LinePart[]): string => parts.map((part) => part.spoken).join('')

/** The old page on all tags, as main shows it. */
function oldPage(sessions: readonly SessionRecord[], today: string) {
  const view = statsPageView({ sessions, today, filter: ALL_TAGS, tags: [], lastReadTags: null })
  if (view.state !== 'ready') {
    throw new Error(`The old page is ${view.state}`)
  }
  const total = (key: 'week' | 'year') => {
    const found = view.totals.find((entry) => entry.key === key)
    if (found === undefined) {
      throw new Error(`No total for ${key}`)
    }
    return found
  }
  return { view, week: total('week'), year: total('year') }
}

/** Compares one set, and says how many of its days and half years it looked at. */
function compare({ today, sessions }: RandomSet): { readonly days: number; readonly halves: number } {
  const old = oldPage(sessions, today)
  const numbers = historyNumbers(sessions, today)
  if (numbers === null) {
    throw new Error('No numbers')
  }

  // The sentence: this week and the streak.
  const { days: streakDays, state } = old.view.streak
  const nothing = numbers.weekSeconds === 0
  expect(old.week.text === '0m').toBe(nothing)
  const streakWords = streakDays < 2 ? '.' : `, and ${old.view.streak.text} in a row.${state === 'at_risk' ? ' Focus today to keep it going.' : ''}`
  expect(text(historySentence(numbers, false))).toBe(`${nothing ? 'Nothing yet' : old.week.text} this week${streakWords}`)
  expect(spoken(historySentence(numbers, false))).toBe(`${nothing ? 'Nothing yet' : old.week.spoken} this week${streakWords}`)

  // The last 7 days. The old page's bars go by its one-hour floor, the new ones by the busiest day (B2).
  const oldDays = old.view.chart.days
  expect(numbers.bars.map((bar: HistoryBar) => [bar.date, bar.label, bar.isToday, bar.time.join(' '), bar.spoken])).toEqual(
    oldDays.map((day) => [day.date, day.label, day.isToday, day.text, `${day.spokenLabel}, ${day.spoken}`]),
  )
  const busiest = Math.max(...oldDays.map((day) => day.ratio))
  expect(numbers.bars.map((bar) => bar.height)).toEqual(oldDays.map((day) => (day.ratio === 0 ? 3 : Math.max(3, Math.round((day.ratio / busiest) * 124)))))

  // Each session counts once.
  expect([...numbers.sessionsIn.values()].reduce((sum, count) => sum + count, 0)).toBe(Number(old.view.countedSessions.text))

  // Every half year: its days against the old heat map, and its year's line against the old page.
  const oldYears = new Map<number, ReturnType<typeof heatMapView>>()
  const oldYear = (year: number) => {
    const known = oldYears.get(year) ?? heatMapView({ sessions, totals: old.view.dayTotals, today, yearShown: year })
    oldYears.set(year, known)
    return known
  }
  const sessionYears = new Set(sessions.map((session) => yearOf(session.localDate)))
  let days = 0
  let back = 0
  for (;;) {
    const half = historyHalf(numbers, today, back)
    // One check for all of its days: one for each is 300,000 of them, which takes seconds.
    const different: string[] = []
    for (const cell of half.rows.flat()) {
      const year = yearOf(cell.date)
      const map = oldYear(year)
      const now = `${cell.date}, shade ${cell.level}, ${cell.focusable ? cell.name : 'blank'}`
      if (map.year === year) {
        const old = heatMapCell(map, cell.date)
        const before = `${old?.date}, shade ${old?.level}, ${old?.focusable === true ? old.name : 'blank'}`
        if (now !== before) {
          different.push(`${now}; the old page: ${before}`)
        }
      } else if (sessionYears.has(year) || cell.level !== (cell.date > today ? null : 0)) {
        // A year the old arrows didn't reach, because no session is dated in it: blank after today, and no focus before.
        different.push(`${now}; the old page has no such year`)
      }
      days += 1
    }
    expect(different).toEqual([])
    const year = yearOf(half.startDay)
    const count = sessions.filter((session) => yearOf(session.localDate) === year).length
    // The old page counted only today's year. Another one's time is what it gave on that year's last day.
    const time = year === yearOf(today) ? old.year : oldPage(sessions, yearEnd(year)).year
    const when = year === yearOf(today) ? 'this year' : `in ${year}`
    const none = year === yearOf(today) ? 'Nothing yet' : 'Nothing'
    const longest = `${old.view.longestStreak.text} is your longest streak.`
    const counted = `${count} ${count === 1 ? 'session' : 'sessions'}`
    expect(text(half.yearLine)).toBe(`${count === 0 ? none : `${time.text} in ${counted}`} ${when}. ${longest}`)
    expect(spoken(half.yearLine)).toBe(`${count === 0 ? none : `${time.spoken} in ${counted}`} ${when}. ${longest}`)
    if (half.arrows === null || half.arrows.earlier.goesTo === null) {
      break
    }
    back = half.arrows.earlier.goesTo.back
  }
  return { days, halves: back + 1 }
}

describe('the new History against the old Stats page, on all tags', () => {
  it(`gives the same numbers for ${SETS} random sets of sessions`, () => {
    let days = 0
    let halves = 0
    for (let seed = 1; seed <= SETS; seed += 1) {
      const set = randomSet(seed)
      try {
        const seen = compare(set)
        days += seen.days
        halves += seen.halves
      } catch (error) {
        throw new Error(`Set ${seed}, today ${set.today}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
      }
    }
    expect(days).toBe(halves * 182)
    expect(halves).toBeGreaterThan(SETS)
  }, 60_000)

  it('the sets have what they are for: overlaps, days ahead, leap days, streaks at risk and years without sessions', () => {
    const seen = { overlap: 0, ahead: 0, leapDay: 0, atRisk: 0, streak: 0, emptyYear: 0, sunday: 0, nothingThisWeek: 0, several: 0 }
    for (let seed = 1; seed <= SETS; seed += 1) {
      const { today, sessions } = randomSet(seed)
      const { view, week } = oldPage(sessions, today)
      const total = [...view.dayTotals.values()].reduce((sum, seconds) => sum + seconds, 0)
      seen.overlap += total < sessions.reduce((sum, session) => sum + session.focusedSeconds, 0) ? 1 : 0
      seen.ahead += sessions.some((session) => session.localDate > today) ? 1 : 0
      seen.leapDay += sessions.some((session) => session.localDate.endsWith('-02-29')) ? 1 : 0
      seen.atRisk += view.streak.state === 'at_risk' && view.streak.days >= 2 ? 1 : 0
      seen.streak += view.streak.state === 'going' && view.streak.days >= 2 ? 1 : 0
      seen.emptyYear += sessions.every((session) => yearOf(session.localDate) !== yearOf(today)) ? 1 : 0
      seen.sunday += weekdayOf(today) === 0 ? 1 : 0
      seen.nothingThisWeek += week.text === '0m' ? 1 : 0
      seen.several += new Set(sessions.map((session) => yearOf(session.localDate))).size >= 3 ? 1 : 0
    }
    for (const [what, count] of Object.entries(seen)) {
      expect(count, what).toBeGreaterThanOrEqual(5)
    }
  })
})
