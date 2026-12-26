/**
 * Finished sessions by day, about a month at a time: the list in History (spec
 * 5; handoff 4.5, 4.6; D-153, D-175, D-181 to D-183). Pure functions over the
 * session log's checked sessions and today's local date (D-69), so every rule
 * is tested here and the page only renders the days. What a row says comes
 * from finished.ts, and each day's total from dayTotals.ts, so the list, the
 * bars and the grid always tell the same story.
 *
 * The list goes from its newest day back to a date, `until`, which only ever
 * moves further back. It is a date and not a number of days or rows, so a
 * session that joins, goes or comes back never pushes another one out.
 */

import type { SessionRecord } from '../timer/session.ts'
import { addDays, dayOfMonth, monthOf, weekdayOf, yearOf } from './dates.ts'
import type { DayTotals } from './dayTotals.ts'
import { type FinishedFrom, type FinishedRow, finishedRow, isLong, newestFirst, rowTag } from './finished.ts'
import { STATS_WORDS } from './statsPage.ts'
import { formatTotal, spokenTotal } from './today.ts'

const YESTERDAY = 'Yesterday'

/** The days a month has here: 30, the newest one it adds included (D-183). */
const MONTH_DAYS = 30

/** What the list is worked out from: when one of these changes, and at no other time (never each second). */
export interface SessionDaysFrom extends FinishedFrom {
  /** Each day's focused seconds, overlap counted once (dayTotals), or null while there are none to show. */
  readonly totals: DayTotals | null
  /**
   * Which of its places the list is in: the steps back of History's half year.
   * In another place it starts over with one month. Null while there are no
   * sessions to say it: then it stays where it was.
   */
  readonly place: number | null
  /** The last date it can start with, or null for the newest day there is, one dated after today included (D-181). */
  readonly newest: string | null
}

/** One day of the list. */
export interface SessionDay {
  /** Its key: the heading changes at midnight, and the day stays the same. */
  readonly date: string
  /** "Today", "Yesterday", "Saturday, December 19", or "Friday, January 1, 2027" in another year than today's. */
  readonly name: string
  /** Its focused time, overlap counted once. None when all it has is the row you are typing in, whose session is gone (D-183). */
  readonly total: { readonly text: string; readonly spoken: string } | null
  /** The newest start first. */
  readonly rows: readonly FinishedRow[]
}

/** A row, and the session it was made from. */
interface MadeRow {
  readonly session: SessionRecord
  readonly row: FinishedRow
}

export interface SessionDays {
  readonly from: SessionDaysFrom
  /** The newest day first. */
  readonly days: readonly SessionDay[]
  /** It has every day back to this date, or null before there was one to start with. */
  readonly until: string | null
  /** The newest day that isn't shown yet, or null when it goes back to the first session ever. */
  readonly older: string | null
  /** A session of an hour or more is among all of them, shown or not, so nothing shifts as more days load (D-175, D-183). */
  readonly hasHours: boolean
  readonly place: number | null
  readonly made: ReadonlyMap<string, MadeRow>
}

/** A day's heading (D-181). Never "Tomorrow", which would read like a plan. */
export function dayName(date: string, today: string): string {
  if (date === today) {
    return STATS_WORDS.today
  }
  if (date === addDays(today, -1)) {
    return YESTERDAY
  }
  const year = yearOf(date) === yearOf(today) ? '' : `, ${yearOf(date)}`
  return `${STATS_WORDS.days[weekdayOf(date)]}, ${STATS_WORDS.months[monthOf(date) - 1]} ${dayOfMonth(date)}${year}`
}

/** Where a month ends that starts with `date` and goes back. */
const monthFrom = (date: string): string => addDays(date, 1 - MONTH_DAYS)

/** The same in every field: rows and headings are made of plain values. */
function isSame<T extends object>(a: T, b: T): boolean {
  return (Object.keys(a) as (keyof T)[]).every((key) => a[key] === b[key])
}

/** The session's row: the very same one as long as it says the same, also after all sessions were read again (P1). */
function madeRow(session: SessionRecord, from: SessionDaysFrom, last: SessionDays | null): MadeRow {
  const before = last?.made.get(session.id)
  if (before !== undefined && before.session === session && last?.from.locale === from.locale && before.row.tag === rowTag(session.tagId, from)) {
    return before
  }
  const row = finishedRow(session, from)
  return { session, row: before !== undefined && isSame(before.row, row) ? before.row : row }
}

/** A day, or the very same one as before if nothing in it changed. */
function keptDay(day: SessionDay, before: SessionDay | undefined): SessionDay {
  const isKept =
    before !== undefined &&
    before.name === day.name &&
    before.total?.text === day.total?.text &&
    before.rows.length === day.rows.length &&
    before.rows.every((row, index) => row === day.rows[index])
  return isKept ? before : day
}

/** The list back to `until`, which starts over from the newest day if it is null, or if every day after it has gone. */
function daysBackTo(until: string | null, from: SessionDaysFrom, last: SessionDays | null): SessionDays {
  const byDate = new Map<string, SessionRecord[]>()
  let hasHours = from.sessions === null && last !== null && last.hasHours
  const add = (session: SessionRecord): void => {
    const others = byDate.get(session.localDate)
    if (others === undefined) {
      byDate.set(session.localDate, [session])
    } else {
      others.push(session)
    }
    hasHours ||= isLong(session)
  }
  from.sessions?.forEach(add)
  const { newest } = from
  // Dates in this form sort as text.
  const dates = [...byDate.keys()].filter((date) => newest === null || date <= newest).sort().reverse()
  const back = dates.length > 0 && (until === null || dates[0] < until) ? monthFrom(dates[0]) : until

  const shown = dates.filter((date) => back !== null && date >= back)
  // The row you are typing in stays, and so does its day (D-179, D-183).
  const held = from.held ?? null
  if (held !== null) {
    if (byDate.get(held.localDate)?.some(({ id }) => id === held.id) !== true) {
      add(held)
    }
    if (!shown.includes(held.localDate)) {
      shown.push(held.localDate)
      shown.sort().reverse()
    }
  }

  const made = new Map<string, MadeRow>()
  const daysBefore = new Map(last?.days.map((day) => [day.date, day]))
  const days = shown.map((date): SessionDay => {
    const rows = (byDate.get(date) ?? []).sort(newestFirst).map((session) => {
      const one = madeRow(session, from, last)
      made.set(session.id, one)
      return one.row
    })
    const seconds = from.totals?.get(date)
    const total = seconds === undefined ? null : { text: formatTotal(seconds), spoken: spokenTotal(seconds) }
    return keptDay({ date, name: dayName(date, from.today), total, rows }, daysBefore.get(date))
  })
  return {
    from,
    days,
    until: back,
    older: dates.find((date) => back !== null && date < back) ?? null,
    hasHours,
    place: from.place ?? last?.place ?? null,
    made,
  }
}

/**
 * The list after `last`, or as the page opens (null): one month, or as far
 * back as it was. The same list if nothing it is worked out from changed, so a
 * tick of the clock costs nothing.
 *
 * Every session is there once, under its stored local date, in order of the
 * real moment it started. A half year whose list starts at its last day, with
 * nothing on it, starts with the next older day that has a session, however
 * far back (D-183).
 */
export function sessionDays(last: SessionDays | null, from: SessionDaysFrom): SessionDays {
  if (last === null) {
    return daysBackTo(null, from, null)
  }
  if (isSame(from, last.from)) {
    return last
  }
  const isElsewhere = from.place !== null && last.place !== null && from.place !== last.place
  return daysBackTo(isElsewhere ? null : last.until, from, last)
}

/** The list with its next month: 30 days counted back from the newest day not shown yet, so a gap of any length is skipped (D-183). */
export function withNextMonth(list: SessionDays): SessionDays {
  return list.older === null ? list : daysBackTo(monthFrom(list.older), list.from, list)
}

/** The rows left below the one with focus when the next month has to come: held down, Tab is quicker than scrolling. */
const ROWS_AHEAD = 10

/** The row `id` is one of the last there are, so the next month loads (D-183). */
export function isNearEnd(rows: readonly Pick<FinishedRow, 'id'>[], id: string | null): boolean {
  return id !== null && rows.slice(-ROWS_AHEAD).some((row) => row.id === id)
}
