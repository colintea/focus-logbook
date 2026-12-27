import { describe, expect, it } from 'vitest'
import type { SessionRecord } from '../timer/session.ts'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { AZ_104, READING_DELETED, WRITING } from '../testing/tags.ts'
import { addDays, weekdayOf, yearOf } from './dates.ts'
import { type HistoryBar, historyHalf, historyNumbers, historySentence, type LinePart } from './history.ts'
import { sessionsWithTag, tagNumbers, tagSentence } from './tagPage.ts'

// What matters most in slices R7a and R8a: every number on History and on a
// tag's page is right for the same sessions. Random sessions, from a fixed
// seed so a failure comes back the same: overlaps, one to four years, leap
// days, both ends of a year and of a week, and dates up to 3 days after today.
// They are counted here a second time in the simplest way there is: second by
// second, and day by day.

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

/** The tags a session has: two of them, and none. */
const TAG_IDS = [AZ_104.id, WRITING.id, null]

function randomSet(seed: number): RandomSet {
  const random = randomFrom(seed)
  // Its own numbers, so the sessions are the ones they were before there were tags.
  const randomTag = randomFrom(seed + 1_000_000)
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
    const tagId = TAG_IDS[Math.floor(randomTag() * TAG_IDS.length)]
    if (random() < 0.3) {
      const pause = whole(1, 1800)
      return sessionOn(date, { start, tagId, stretches: [[0, first], [first + pause, first + pause + whole(1, 3600)]] })
    }
    return sessionOn(date, { start, tagId, focusedSeconds: first })
  })
  return { today, sessions }
}

// --- The simple count ---------------------------------------------------------

/** Focused seconds per date: every second with a session running, marked and counted once. */
function secondsPerDay(sessions: readonly SessionRecord[]): ReadonlyMap<string, number> {
  const marked = new Map<string, Uint8Array>()
  const perDay = new Map<string, number>()
  for (const { localDate, stretches } of sessions) {
    // None of these runs past midnight in UTC, so a day's seconds hold it.
    const midnight = Date.parse(`${localDate}T00:00:00.000Z`)
    const seconds = marked.get(localDate) ?? new Uint8Array(86_400)
    marked.set(localDate, seconds)
    let added = 0
    for (const { start, end } of stretches) {
      const last = (Date.parse(end) - midnight) / 1000
      for (let second = (Date.parse(start) - midnight) / 1000; second < last; second += 1) {
        added += seconds[second] === 0 ? 1 : 0
        seconds[second] = 1
      }
    }
    perDay.set(localDate, (perDay.get(localDate) ?? 0) + added)
  }
  return perDay
}

/** "1h 5m" and "1 hour 5 minutes", in whole minutes; hours alone from 100. */
function timeTexts(seconds: number): { readonly shown: string; readonly spoken: string } {
  const all = Math.floor(seconds / 60)
  const hours = Math.floor(all / 60)
  const left = hours >= 100 ? 0 : all % 60
  const shown = [hours > 0 ? `${hours}h` : '', left > 0 ? `${left}m` : ''].filter((part) => part !== '')
  const spoken = [hours > 0 ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : '', left > 0 ? `${left} ${left === 1 ? 'minute' : 'minutes'}` : ''].filter((part) => part !== '')
  return { shown: shown.join(' ') || '0m', spoken: spoken.join(' ') || '0 minutes' }
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

interface SimpleCount {
  readonly perDay: ReadonlyMap<string, number>
  readonly weekSeconds: number
  /** The current streak in days, and whether it ends tonight without a session. */
  readonly streak: number
  readonly atRisk: boolean
  readonly longest: number
}

function simpleCount(sessions: readonly SessionRecord[], today: string): SimpleCount {
  const perDay = secondsPerDay(sessions)
  const has = (date: string): boolean => perDay.has(date)
  // Back to Sunday, then on to Saturday, a day at a time.
  let day = today
  while (weekdayOf(day) !== 0) {
    day = addDays(day, -1)
  }
  let weekSeconds = 0
  for (let index = 0; index < 7; index += 1) {
    weekSeconds += perDay.get(addDays(day, index)) ?? 0
  }
  // A session dated 1 or 2 days ahead counts as today's (D-127); without one, a streak up to yesterday is at risk.
  const hasToday = [0, 1, 2].some((days) => has(addDays(today, days)))
  let streak = hasToday ? 1 : 0
  for (let back = 1; has(addDays(today, -back)); back += 1) {
    streak += 1
  }
  // Never shorter than the current one, which that rule can make a day longer.
  let longest = streak
  for (const date of perDay.keys()) {
    let length = 1
    while (has(addDays(date, length))) {
      length += 1
    }
    longest = Math.max(longest, length)
  }
  return { perDay, weekSeconds, streak, atRisk: !hasToday && streak > 0, longest }
}

// --- The pages against it -------------------------------------------------------

const text = (parts: readonly LinePart[]): string => parts.map((part) => part.text).join('')
const spoken = (parts: readonly LinePart[]): string => parts.map((part) => part.spoken).join('')

/** The last 7 days, on either page. */
function compareBars(bars: readonly HistoryBar[], { perDay }: SimpleCount, today: string): void {
  const week = [-6, -5, -4, -3, -2, -1, 0].map((days) => addDays(today, days))
  const busiest = Math.max(...week.map((date) => perDay.get(date) ?? 0))
  expect(bars.map((bar) => [bar.date, bar.label, bar.isToday, bar.isEmpty, bar.time.join(' '), bar.spoken, bar.height])).toEqual(
    week.map((date) => {
      const seconds = perDay.get(date) ?? 0
      const name = date === today ? 'Today' : DAYS[weekdayOf(date)]
      const time = timeTexts(seconds)
      const height = seconds === 0 ? 3 : Math.max(3, Math.round((seconds / busiest) * 124))
      return [date, name === 'Today' ? name : name.slice(0, 3), date === today, seconds === 0, time.shown, `${name}, ${time.spoken}`, height]
    }),
  )
}

/** Compares History on one set, and says how many of its days and half years it looked at. */
function compareHistory({ today, sessions }: RandomSet): { readonly days: number; readonly halves: number } {
  const count = simpleCount(sessions, today)
  const numbers = historyNumbers(sessions, today)
  if (numbers === null) {
    throw new Error('No numbers')
  }

  // The sentence: this week and the streak.
  const week = timeTexts(count.weekSeconds)
  const streakWords = count.streak < 2 ? '.' : `, and ${count.streak} days in a row.${count.atRisk ? ' Focus today to keep it going.' : ''}`
  expect(text(historySentence(numbers, false))).toBe(`${count.weekSeconds === 0 ? 'Nothing yet' : week.shown} this week${streakWords}`)
  expect(spoken(historySentence(numbers, false))).toBe(`${count.weekSeconds === 0 ? 'Nothing yet' : week.spoken} this week${streakWords}`)
  compareBars(numbers.bars, count, today)

  // Every half year: its days, and its year's line.
  let days = 0
  let back = 0
  for (;;) {
    const half = historyHalf(numbers, today, back)
    // One check for all of its days: one for each is 300,000 of them, which takes seconds.
    const different: string[] = []
    for (const cell of half.rows.flat()) {
      const seconds = count.perDay.get(cell.date) ?? 0
      const wholeMinutes = Math.floor(seconds / 60)
      const level = [0, 30, 60, 120].filter((most) => wholeMinutes > most).length
      const [year, month, day] = cell.date.split('-').map(Number)
      const when = `${DAYS[weekdayOf(cell.date)]}, ${MONTHS[month - 1]} ${day}, ${year}`
      const now = `shade ${cell.level}, ${cell.focusable ? `${cell.name}; ${cell.tooltip}` : 'blank'}`
      const time = timeTexts(seconds)
      const right =
        cell.date > today && seconds === 0
          ? 'shade null, blank'
          : `shade ${level}, ${when}, ${seconds === 0 ? 'no focus' : time.spoken}; ${MONTHS[month - 1].slice(0, 3)} ${day}, ${seconds === 0 ? 'no sessions' : time.shown}`
      if (now !== right) {
        different.push(`${cell.date}: ${now}; counted: ${right}`)
      }
      days += 1
    }
    expect(different).toEqual([])
    const year = yearOf(half.startDay)
    const inYear = sessions.filter((session) => yearOf(session.localDate) === year).length
    const yearTime = timeTexts([...count.perDay].reduce((sum, [date, seconds]) => (date.startsWith(`${year}-`) ? sum + seconds : sum), 0))
    const when = year === yearOf(today) ? 'this year' : `in ${year}`
    const none = year === yearOf(today) ? 'Nothing yet' : 'Nothing'
    const longest = `${count.longest} ${count.longest === 1 ? 'day' : 'days'} is your longest streak.`
    const counted = `${inYear} ${inYear === 1 ? 'session' : 'sessions'}`
    expect(text(half.yearLine)).toBe(`${inYear === 0 ? none : `${yearTime.shown} in ${counted}`} ${when}. ${longest}`)
    expect(spoken(half.yearLine)).toBe(`${inYear === 0 ? none : `${yearTime.spoken} in ${counted}`} ${when}. ${longest}`)
    if (half.arrows === null || half.arrows.earlier.goesTo === null) {
      break
    }
    back = half.arrows.earlier.goesTo.back
  }
  return { days, halves: back + 1 }
}

/** What the pages of a set show, so the next test can say the sets have enough of each. */
type TagLine = 'streak' | 'no streak' | 'nothing yet' | 'last used' | 'never used'

/** Compares one tag's page on one set, and says which line it shows. */
function compareTag({ today, sessions }: RandomSet, tagId: string): TagLine {
  const mine = sessions.filter((session) => session.tagId === tagId)
  const count = simpleCount(mine, today)
  const numbers = tagNumbers(sessionsWithTag(sessions, tagId), today)
  const line = tagSentence('Piano', numbers, today)
  if (mine.length === 0) {
    expect(numbers).toBeNull()
    expect(text(line)).toBe('Nothing here yet. Sessions you tag with Piano show up on this page.')
    return 'never used'
  }
  if (numbers === null) {
    throw new Error('No numbers')
  }
  const all = timeTexts([...count.perDay.values()].reduce((sum, seconds) => sum + seconds, 0))
  const last = [...count.perDay.keys()].sort().at(-1) ?? ''
  compareBars(numbers.bars, count, today)

  const isRecent = last >= addDays(today, -6)
  expect(numbers.isRecent).toBe(isRecent)
  if (!isRecent) {
    const [year, month, day] = last.split('-').map(Number)
    const when = `${MONTHS[month - 1]} ${day}${year === yearOf(today) ? '' : `, ${year}`}`
    expect(text(line)).toBe(`${all.shown} in all, last used ${when}.`)
    expect(spoken(line)).toBe(`${all.spoken} in all, last used ${when}.`)
    return 'last used'
  }
  const week = timeTexts(count.weekSeconds)
  const isNothing = count.weekSeconds === 0
  const streakWords = count.streak < 2 ? ', ' : `, and ${count.streak} days in a row. `
  expect(text(line)).toBe(`${isNothing ? 'Nothing yet' : week.shown} this week${streakWords}${all.shown} in all.`)
  expect(spoken(line)).toBe(`${isNothing ? 'Nothing yet' : week.spoken} this week${streakWords}${all.spoken} in all.`)
  return isNothing ? 'nothing yet' : count.streak < 2 ? 'no streak' : 'streak'
}

/** Runs `compare` on every set, and names the set when one is wrong. */
function onEverySet(compare: (set: RandomSet) => void): void {
  for (let seed = 1; seed <= SETS; seed += 1) {
    const set = randomSet(seed)
    try {
      compare(set)
    } catch (error) {
      throw new Error(`Set ${seed}, today ${set.today}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
    }
  }
}

describe('the numbers against a simple count', () => {
  it(`History is right for ${SETS} random sets of sessions`, () => {
    let days = 0
    let halves = 0
    onEverySet((set) => {
      const seen = compareHistory(set)
      days += seen.days
      halves += seen.halves
    })
    expect(days).toBe(halves * 182)
    expect(halves).toBeGreaterThan(SETS)
  }, 60_000)

  it(`a tag’s page is right for the same ${SETS} sets, and every kind of line comes up (N1 to N3)`, () => {
    const seen: Record<TagLine, number> = { streak: 0, 'no streak': 0, 'nothing yet': 0, 'last used': 0, 'never used': 0 }
    onEverySet((set) => {
      // No session has the third one.
      for (const { id } of [AZ_104, WRITING, READING_DELETED]) {
        seen[compareTag(set, id)] += 1
      }
    })
    for (const [line, count] of Object.entries(seen)) {
      expect(count, line).toBeGreaterThanOrEqual(5)
    }
  }, 60_000)

  it('the sets have what they are for: overlaps, days ahead, leap days, streaks at risk and years without sessions', () => {
    const seen = { overlap: 0, overlapInTag: 0, ahead: 0, leapDay: 0, atRisk: 0, streak: 0, emptyYear: 0, sunday: 0, nothingThisWeek: 0, several: 0 }
    const overlaps = (sessions: readonly SessionRecord[]): boolean =>
      [...secondsPerDay(sessions).values()].reduce((sum, seconds) => sum + seconds, 0) < sessions.reduce((sum, session) => sum + session.focusedSeconds, 0)
    onEverySet(({ today, sessions }) => {
      const { streak, atRisk, weekSeconds } = simpleCount(sessions, today)
      seen.overlap += overlaps(sessions) ? 1 : 0
      seen.overlapInTag += overlaps(sessions.filter((session) => session.tagId === AZ_104.id)) ? 1 : 0
      seen.ahead += sessions.some((session) => session.localDate > today) ? 1 : 0
      seen.leapDay += sessions.some((session) => session.localDate.endsWith('-02-29')) ? 1 : 0
      seen.atRisk += atRisk && streak >= 2 ? 1 : 0
      seen.streak += !atRisk && streak >= 2 ? 1 : 0
      seen.emptyYear += sessions.every((session) => yearOf(session.localDate) !== yearOf(today)) ? 1 : 0
      seen.sunday += weekdayOf(today) === 0 ? 1 : 0
      seen.nothingThisWeek += weekSeconds === 0 ? 1 : 0
      seen.several += new Set(sessions.map((session) => yearOf(session.localDate))).size >= 3 ? 1 : 0
    })
    for (const [what, count] of Object.entries(seen)) {
      expect(count, what).toBeGreaterThanOrEqual(5)
    }
  }, 60_000)
})
