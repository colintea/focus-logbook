/**
 * Today's total beside the page's title (spec 6.2, D-82): the focused time of
 * the sessions saved with today's local date. Pure functions: the sessions and
 * today's date are passed in, so tests pick both.
 *
 * Stats are calculated from stored sessions, never kept as running counters
 * (spec 5), so this is worked out from the saved records each time: the
 * checked sessions the Stats page uses too (D-135).
 */

import type { SessionRecord } from '../timer/session.ts'
import { dayTotals, secondsOn } from './dayTotals.ts'

/**
 * Today's focused seconds (D-82, D-135): the day total for `today`, the
 * device's current local date (D-10, D-11), from the shared day totals
 * (dayTotals), so time from sessions that overlap counts once, as on the
 * Stats page (D-127). A session belongs to the day it started, so one that
 * crossed midnight isn't in the new day's total. Seconds are summed first;
 * rounding happens only when the total is shown, so no session loses part of
 * a minute (two 15:30 sessions make 31:00).
 *
 * The sessions are assumed checked (usableSessions), as dayTotals assumes.
 */
export function todayTotalSeconds(sessions: readonly Pick<SessionRecord, 'localDate' | 'stretches'>[], today: string): number {
  return secondsOn(
    dayTotals(sessions.filter((session) => session.localDate === today)),
    today,
  )
}

/**
 * How many sessions are saved with today's local date (D-121): the pop-out's
 * Sessions today. The same day rule as the total: a session belongs to the
 * day it started, so one that crossed midnight isn't counted on the new day.
 * Overlap doesn't change it: each saved session counts once (D-127).
 */
export function todaySessionCount(sessions: readonly Pick<SessionRecord, 'localDate'>[], today: string): number {
  return sessions.filter((session) => session.localDate === today).length
}

/**
 * Today's focused seconds for each tag that has any (handoff 4.1): the times
 * beside the tags in the sidebar. Each is the tag's own day total, worked out
 * from its sessions alone as the page does with the tag chosen, so the two
 * always match: time from its sessions that overlap counts once, and a session
 * belongs to the day it started. A tag with none today has no entry; a
 * session whose tag was deleted has one, which nothing shows.
 *
 * The sessions are assumed checked (usableSessions), as dayTotals assumes.
 */
export function tagSecondsOn(sessions: readonly Pick<SessionRecord, 'localDate' | 'stretches' | 'tagId'>[], today: string): ReadonlyMap<string, number> {
  const todays = sessions.filter((session) => session.localDate === today)
  const tagIds = new Set(todays.map((session) => session.tagId).filter((tagId) => tagId !== null))
  return new Map(
    [...tagIds].map((tagId) => [
      tagId,
      todayTotalSeconds(
        todays.filter((session) => session.tagId === tagId),
        today,
      ),
    ]),
  )
}

/** Whole hours and the minutes left over, with the seconds rounded down. */
function hoursAndMinutes(seconds: number): { readonly hours: number; readonly minutes: number } {
  const minutes = Math.floor(seconds / 60)
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 }
}

/** From this many whole hours, a total shows hours only, so the Stats totals row fits (D-127). */
const HOURS_ONLY_FROM = 100

/**
 * A total as shown on Today, in the sidebar and on Stats: whole minutes, rounded down.
 * `0m`, `59m`, `1h`, `1h 5m`, `1h 15m` (D-82), up to `99h 59m`; from 100
 * hours, hours only: `100h`, `312h` (D-127).
 */
export function formatTotal(seconds: number): string {
  const { hours, minutes } = hoursAndMinutes(seconds)
  if (hours === 0) {
    return `${minutes}m`
  }
  return minutes === 0 || hours >= HOURS_ONLY_FROM ? `${hours}h` : `${hours}h ${minutes}m`
}

const count = (value: number, unit: string): string => `${value} ${unit}${value === 1 ? '' : 's'}`

/**
 * The same total in words, for screen readers, which would read `1h 15m` as
 * letters: `0 minutes`, `1 minute`, `1 hour 15 minutes`, `2 hours`; from
 * 100 hours, hours only: `312 hours` (D-127).
 */
export function spokenTotal(seconds: number): string {
  const { hours, minutes } = hoursAndMinutes(seconds)
  if (hours === 0) {
    return count(minutes, 'minute')
  }
  return minutes === 0 || hours >= HOURS_ONLY_FROM ? count(hours, 'hour') : `${count(hours, 'hour')} ${count(minutes, 'minute')}`
}

/**
 * Today's total at the right of the Today page's title (handoff 4.2): "1h 55m
 * focused", read out as "1 hour 55 minutes focused". Null before the first
 * finished session of the day, and while the sessions can't be read (D-82),
 * so a wrong number never shows.
 */
export function headerTotal(seconds: number | null): { readonly text: string; readonly spoken: string } | null {
  return seconds === null || seconds < 60 ? null : { text: `${formatTotal(seconds)} focused`, spoken: `${spokenTotal(seconds)} focused` }
}
