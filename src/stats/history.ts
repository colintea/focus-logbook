/**
 * The top of History (handoff 4.6; spec 5; D-153, D-159, D-181, D-182): its
 * sentence, the last 7 days, the grid of half a year with its arrows, and the
 * year's line. Pure functions over the session log's checked sessions and
 * today's local date (D-69), so every rule is tested here and the page only
 * renders the result. The math is in dayTotals.ts, streaks.ts and heatMap.ts,
 * which the old page used too, so the numbers are the same. What the grid
 * shares with the old one on a tag's page is in heatGrid.ts.
 *
 * The numbers come in two steps: historyNumbers changes only with the
 * sessions and the date, historyHalf also with the half year shown, so a
 * press on an arrow adds nothing up again. The list of sessions under them is
 * in sessionDays.ts; where it starts comes from here.
 */

import type { SessionRecord } from '../timer/session.ts'
import { addDays, dayNumber, dayOfMonth, daysBetween, monthOf, weekdayOf, weekEnd, weekStart, yearEnd, yearOf, yearStart } from './dates.ts'
import { type DayTotals, dayTotals, lastSevenDays, periodTotals, secondsOn, secondsWithin } from './dayTotals.ts'
import { type HeatCellView, heatDayName, type HeatDays, heatMapCell } from './heatGrid.ts'
import { heatLevel } from './heatMap.ts'
import { daysText, STATS_WORDS } from './statsPage.ts'
import { type CurrentStreak, STREAK_SHOWN_FROM, streaks } from './streaks.ts'
import { formatTotal, spokenTotal } from './today.ts'

/** The words only this page has. The names of the days and months, and the reminder, are in STATS_WORDS. */
export const HISTORY_WORDS = {
  /** All the page says before the first session ever (handoff 4.13). */
  empty: 'Sessions of 15 minutes or more show up here.',
  /** In place of a time, in the sentence and on the year's line. */
  nothingYet: 'Nothing yet',
  /** The same for a year that is over. */
  nothing: 'Nothing',
  thisWeek: 'this week',
  /** Between the time and the streak: "3h 10m this week, and 4 days in a row." */
  and: 'and',
  inARow: 'in a row.',
  /** The bars' name, which isn't on screen. */
  lastSevenDays: 'Last 7 days',
  /** The arrows' names. Where each goes, or why it can't, is its tooltip. */
  earlier: 'Earlier',
  later: 'Later',
  noEarlier: 'No earlier sessions',
  latest: 'This is the latest',
  /** Between the two months of the heading, and in the year's line. */
  to: 'to',
  in: 'in',
  session: 'session',
  sessions: 'sessions',
  thisYear: 'this year',
  /** After "9 days", on the year's line. */
  longestStreak: 'is your longest streak.',
  /** The tooltip of a day without any. */
  noSessions: 'no sessions',
} as const

/** A piece of a line: a number, which is semibold, or the words between. */
export interface LinePart {
  readonly text: string
  /** What screen readers hear: "3 hours 10 minutes" for "3h 10m". */
  readonly spoken: string
  readonly strong: boolean
}

// The three kinds of piece, for a tag's sentence too (tagPage.ts).
export const strong = (text: string, spoken = text): LinePart => ({ text, spoken, strong: true })
export const words = (text: string): LinePart => ({ text, spoken: text, strong: false })
export const time = (seconds: number): LinePart => strong(formatTotal(seconds), spokenTotal(seconds))

// --- The sentence and the last 7 days ---------------------------------------------

/** One of the last 7 days: its time, its bar, and its name under it. */
export interface HistoryBar {
  readonly date: string
  readonly isToday: boolean
  /** "1h" and "40m", which take a line each in a narrow window (D-182), or one of the two. */
  readonly time: readonly string[]
  /** In px: 124 for the busiest day, 3 for a day with nothing. */
  readonly height: number
  /** Nothing that day: a thin line instead of a bar. */
  readonly isEmpty: boolean
  /** "Fri", or "Today" for the last. */
  readonly label: string
  /** "Friday, 1 hour 40 minutes". */
  readonly spoken: string
}

/** The busiest day's bar, and the thin line of a day with nothing, in px (from the prototype). */
const TALLEST_BAR = 124
const EMPTY_BAR = 3

function historyBars(totals: DayTotals, today: string): readonly HistoryBar[] {
  const week = lastSevenDays(totals, today)
  const busiest = Math.max(...week.map((day) => day.seconds))
  return week.map(({ date, seconds, isToday }) => ({
    date,
    isToday,
    time: formatTotal(seconds).split(' '),
    // In whole px, as drawn. A short day beside a very long one is never thinner than a day with nothing.
    height: seconds === 0 ? EMPTY_BAR : Math.max(EMPTY_BAR, Math.round((seconds / busiest) * TALLEST_BAR)),
    isEmpty: seconds === 0,
    label: isToday ? STATS_WORDS.today : STATS_WORDS.shortDays[weekdayOf(date)],
    spoken: `${isToday ? STATS_WORDS.today : STATS_WORDS.days[weekdayOf(date)]}, ${spokenTotal(seconds)}`,
  }))
}

/** What the page works out from the sessions and the date, whichever half year shows. */
export interface HistoryNumbers {
  /** Focused seconds per local date. */
  readonly totals: DayTotals
  /** How many sessions each calendar year has. */
  readonly sessionsIn: ReadonlyMap<number, number>
  /** The first date with a session. */
  readonly earliest: string
  /** This week's focused seconds, Sunday to Saturday, a session dated later in it included. */
  readonly weekSeconds: number
  readonly streak: CurrentStreak
  /** The longest streak ever, in days. */
  readonly longest: number
  readonly bars: readonly HistoryBar[]
}

/** Everything but the grid and the year's line, or null before the first session ever. */
export function historyNumbers(sessions: readonly SessionRecord[], today: string): HistoryNumbers | null {
  if (sessions.length === 0) {
    return null
  }
  const totals = dayTotals(sessions)
  const dates = [...totals.keys()]
  const { current, longest } = streaks(dates, today)
  const sessionsIn = new Map<number, number>()
  for (const { localDate } of sessions) {
    const year = yearOf(localDate)
    sessionsIn.set(year, (sessionsIn.get(year) ?? 0) + 1)
  }
  return {
    totals,
    sessionsIn,
    earliest: dates.reduce((first, date) => (date < first ? date : first)),
    weekSeconds: periodTotals(totals, today).week,
    streak: current,
    longest,
    bars: historyBars(totals, today),
  }
}

/** The session has the same date and the same times. */
function hasSameTimes(a: SessionRecord, b: SessionRecord): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.localDate === b.localDate &&
      a.focusedSeconds === b.focusedSeconds &&
      a.stretches.length === b.stretches.length &&
      a.stretches.every(({ start, end }, index) => start === b.stretches[index].start && end === b.stretches[index].end))
  )
}

/**
 * The sessions to work the numbers out from: `last` as long as none was added,
 * deleted or brought back. A note is saved letter by letter, and with it comes
 * a new list of all sessions, but no number depends on it (P1).
 */
export function sessionsToCount(last: readonly SessionRecord[] | null, sessions: readonly SessionRecord[] | null): readonly SessionRecord[] | null {
  const isSame = last !== null && sessions !== null && last.length === sessions.length && sessions.every((session, index) => hasSameTimes(session, last[index]))
  return isSame ? last : sessions
}

/**
 * "3h 10m this week, and 4 days in a row." The streak shows from 2 days, and
 * while it is at risk the sentence ends with the reminder (D-159). A line
 * about trouble takes the reminder's place, and only that (spec 6.10).
 */
export function historySentence({ weekSeconds, streak }: Pick<HistoryNumbers, 'weekSeconds' | 'streak'>, hasTrouble: boolean): readonly LinePart[] {
  const week = weekSeconds === 0 ? strong(HISTORY_WORDS.nothingYet) : time(weekSeconds)
  if (streak.days < STREAK_SHOWN_FROM) {
    return [week, words(` ${HISTORY_WORDS.thisWeek}.`)]
  }
  const reminder = streak.state === 'at_risk' && !hasTrouble ? ` ${STATS_WORDS.keepItGoing}` : ''
  return [week, words(` ${HISTORY_WORDS.thisWeek}, ${HISTORY_WORDS.and} `), strong(daysText(streak.days)), words(` ${HISTORY_WORDS.inARow}${reminder}`)]
}

// --- The half year shown ----------------------------------------------------------

/** The grid's columns, one a week, and the days an arrow moves it by. */
const WEEKS = 26
export const HALF_YEAR_DAYS = WEEKS * 7

/** The first day of a half year, a Sunday: `back` steps before the one that ends with this week. */
function firstDayOf(today: string, back: number): string {
  return addDays(weekStart(today), 7 - HALF_YEAR_DAYS - back * HALF_YEAR_DAYS)
}

/** How many steps back the half year is that holds the earliest session: 0 when the latest does. */
function oldestBack(earliest: string, today: string): number {
  return Math.max(0, Math.ceil(daysBetween(earliest, firstDayOf(today, 0)) / HALF_YEAR_DAYS))
}

/** The day a half year is named and counted by: today in the latest, whatever is dated after it (D-181), else its last Saturday. */
function lastDayOf(today: string, back: number): string {
  return back === 0 ? today : addDays(firstDayOf(today, back), HALF_YEAR_DAYS - 1)
}

/** "July to December 2026", or "July 2026 to January 2027" across a New Year: from the month of the first week's Saturday (D-182). */
function headingOf(today: string, back: number): string {
  const first = weekEnd(firstDayOf(today, back))
  const last = lastDayOf(today, back)
  const month = (date: string): string => STATS_WORDS.months[monthOf(date) - 1]
  const firstYear = yearOf(first) === yearOf(last) ? '' : ` ${yearOf(first)}`
  return `${month(first)}${firstYear} ${HISTORY_WORDS.to} ${month(last)} ${yearOf(last)}`
}

/** "Dec 4, 50m", or "Dec 5, no sessions". */
function dayTooltip(date: string, minutes: number, seconds: number): string {
  return `${STATS_WORDS.shortMonths[monthOf(date) - 1]} ${dayOfMonth(date)}, ${minutes === 0 ? HISTORY_WORDS.noSessions : formatTotal(seconds)}`
}

/** A day of the grid: blank after today, unless a session is dated on it (D-181). */
function dayCell(date: string, totals: DayTotals, today: string): HeatCellView {
  const seconds = secondsOn(totals, date)
  if (date > today && seconds === 0) {
    return { focusable: false, date, level: null }
  }
  const minutes = Math.floor(seconds / 60)
  return { focusable: true, date, level: heatLevel(minutes), name: heatDayName(date, seconds), tooltip: dayTooltip(date, minutes, seconds) }
}

/** "90h 50m in 226 sessions this year. 9 days is your longest streak." */
function yearLine({ totals, sessionsIn, longest }: HistoryNumbers, today: string, back: number): readonly LinePart[] {
  const year = yearOf(lastDayOf(today, back))
  const isThisYear = year === yearOf(today)
  const when = isThisYear ? HISTORY_WORDS.thisYear : `${HISTORY_WORDS.in} ${year}`
  const count = sessionsIn.get(year) ?? 0
  const focus =
    count === 0
      ? [strong(isThisYear ? HISTORY_WORDS.nothingYet : HISTORY_WORDS.nothing)]
      : [
          time(secondsWithin(totals, yearStart(year), yearEnd(year))),
          words(` ${HISTORY_WORDS.in} `),
          strong(`${count} ${count === 1 ? HISTORY_WORDS.session : HISTORY_WORDS.sessions}`),
        ]
  return [...focus, words(` ${when}. `), strong(daysText(longest)), words(` ${HISTORY_WORDS.longestStreak}`)]
}

/** One of the two arrows beside the heading. */
export interface HistoryArrow {
  /** "Earlier", "Later". */
  readonly name: string
  /** The half year it goes to, or at either end why it can't. */
  readonly tooltip: string
  /** The steps back a press leads to and what is read out then, or null at the end: greyed, but focusable, and a press does nothing. */
  readonly goesTo: HistoryStep | null
}

export interface HistoryStep {
  readonly back: number
  /** The new heading. */
  readonly spoken: string
}

/** Where the page is: which half year, and in which list of sessions under it. */
export interface HistoryPlace {
  /** The visit it belongs to: the key of the page's address, which a press on History in the sidebar changes too. */
  readonly visit: string
  /** The steps back from the latest half year. */
  readonly back: number
  /** The presses on an arrow in this visit. With each the list starts over, and fades in (D-183). */
  readonly presses: number
}

/** Each visit starts at the latest half year, a press on History while it shows too (D-182, D-183). */
export function historyPlace(last: HistoryPlace | null, visit: string): HistoryPlace {
  return last?.visit === visit ? last : { visit, back: 0, presses: 0 }
}

/** What the arrows move: the grid, the year's line and where the list of sessions starts. */
export interface HistoryHalf extends HeatDays {
  /** The half year shown, in steps back from the latest: fewer than asked for when no session is that old any more. */
  readonly back: number
  /** The last date the list of sessions can start with, or null for the newest day there is, one dated after today included (D-181, D-183). */
  readonly newest: string | null
  /** "July to December 2026", which names the grid too. */
  readonly heading: string
  /** "Jul" over the week with July 1, also while that day is still ahead; no entry for the other weeks. */
  readonly months: readonly { readonly text: string; readonly column: number }[]
  /** Where the grid's day starts: today, or the last day of an earlier half year. */
  readonly startDay: string
  /** None while the latest half year has every session. */
  readonly arrows: { readonly earlier: HistoryArrow; readonly later: HistoryArrow } | null
  readonly yearLine: readonly LinePart[]
}

/**
 * The half year `back` steps before the one that ends with this week. When
 * there is no session that far back any more, the oldest one there is.
 */
export function historyHalf(numbers: HistoryNumbers, today: string, back: number): HistoryHalf {
  const oldest = oldestBack(numbers.earliest, today)
  const shown = Math.min(back, oldest)
  const first = firstDayOf(today, shown)
  const rows = Array.from({ length: 7 }, (_, row) => Array.from({ length: WEEKS }, (_, week) => dayCell(addDays(first, week * 7 + row), numbers.totals, today)))
  const months = Array.from({ length: WEEKS }, (_, column) => {
    const firstOfMonth = rows.map((row) => row[column].date).find((date) => dayOfMonth(date) === 1)
    return firstOfMonth === undefined ? null : { text: STATS_WORDS.shortMonths[monthOf(firstOfMonth) - 1], column }
  })
  const focusable = rows.flat().filter((cell) => cell.focusable)
  const arrow = (name: string, to: number, isEnd: boolean, reason: string): HistoryArrow => {
    const heading = headingOf(today, to)
    return { name, tooltip: isEnd ? reason : heading, goesTo: isEnd ? null : { back: to, spoken: heading } }
  }
  return {
    back: shown,
    newest: shown === 0 ? null : lastDayOf(today, shown),
    heading: headingOf(today, shown),
    months: months.filter((month) => month !== null),
    rows,
    firstDay: first,
    lastDay: focusable.reduce((last, { date }) => (date > last ? date : last), first),
    startDay: lastDayOf(today, shown),
    arrows:
      oldest === 0
        ? null
        : {
            earlier: arrow(HISTORY_WORDS.earlier, shown + 1, shown === oldest, HISTORY_WORDS.noEarlier),
            later: arrow(HISTORY_WORDS.later, shown - 1, shown === 0, HISTORY_WORDS.latest),
          },
    yearLine: yearLine(numbers, today, shown),
  }
}

/** The grid's day, its one Tab stop: the day last moved to, or the one it starts on when that day isn't there or is blank. */
export function historyDay(kept: string | null, half: HistoryHalf): string {
  return kept !== null && heatMapCell(half, kept)?.focusable === true ? kept : half.startDay
}

/**
 * What tells a day's square from the others in its row, so a square stays the
 * same element. A press on an arrow moves every day by 182, so each square
 * takes the day in its place, and its color changes slowly. When a week
 * starts, each day keeps its square, and only the oldest week's turn into the
 * new week's: keyboard focus stays on its day.
 */
export function historySquare(date: string): number {
  return ((dayNumber(date) % HALF_YEAR_DAYS) + HALF_YEAR_DAYS) % HALF_YEAR_DAYS
}
