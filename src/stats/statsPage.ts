/**
 * The old Stats page's view (spec 5; D-125, D-127, D-128, D-131, D-134), which
 * only a tag's page has now, until slice R8: worked out from the session log's
 * checked sessions, today's local date, the tag and the tags. A pure function,
 * like the other page modules, so these rules are tested here and the page
 * only renders (D-69). Every word the page shows is in STATS_WORDS, and
 * History uses some of them too (history.ts).
 *
 * The heat map (slice 15) reads the same day totals, exposed as `dayTotals`;
 * its view is built in heatMapView.ts.
 */

import type { SessionRecord } from '../timer/session.ts'
import type { Tag } from '../timer/tags.ts'
import { completion } from './completion.ts'
import { weekdayOf } from './dates.ts'
import { type DayTotals, dayTotals, lastSevenDays, periodTotals, type PeriodTotals } from './dayTotals.ts'
import { filterSessions, type TagFilter } from './filter.ts'
import { type StreakState, streaks } from './streaks.ts'
import { formatTotal, spokenTotal } from './today.ts'

/** Every word of the old Stats page (D-128, D-131, D-134), and the title of History, its new name (handoff 4.6). */
export const STATS_WORDS = {
  title: 'History',
  /** Under the title while there are no sessions at all, whatever the filter (D-134). */
  empty: 'Your stats fill in as you finish focus sessions of 15 minutes or more.',
  /** The title of a tag's page while the tag's name was never read (D-106), as the timer's pill says it. */
  unknownTag: 'Tag',
  // The totals row (spec 5).
  totals: 'Focus totals',
  today: 'Today',
  thisWeek: 'This week',
  thisMonth: 'This month',
  thisYear: 'This year',
  allTime: 'All time',
  // Last 7 days (D-34, D-128).
  lastSevenDays: 'Last 7 days',
  /** After the seven days' total: "8h 20m total". */
  total: 'total',
  shortDays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  // The streak list (D-127, D-131).
  streaksAndCompletion: 'Streaks and completion',
  currentStreak: 'Current streak',
  atRisk: 'at risk',
  /** Under the current streak, only while it is at risk (D-131). */
  keepItGoing: 'Focus today to keep it going.',
  longestStreak: 'Longest streak',
  completionRate: 'Completion rate',
  /** The completion rate with no sessions, shown (D-127). */
  noRate: '—',
  /** The same, for screen readers. */
  noRateSpoken: 'no sessions yet',
  countedSessions: 'Counted sessions',
  /** A streak's length: "1 day", "12 days", "0 days". */
  day: 'day',
  daysUnit: 'days',
  // The heat map (D-123, D-124, D-126, D-132, D-136).
  months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  shortMonths: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  /** The weekday labels in a 54-week year, for the rows of Monday, Wednesday and Friday (D-136). */
  weekdayLetters: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
  /** The grid's name: "Focus per day in 2026". */
  focusPerDayIn: 'Focus per day in',
  /** The legend, read as one image (D-124 note). */
  legendName: 'Shades: no focus, up to 30 minutes, 31 to 60 minutes, 61 to 120 minutes, over 120 minutes',
  less: 'Less',
  more: 'More',
  /** A day's name ends "…, no focus" (D-126). */
  noFocusSpoken: 'no focus',
  /** A day's tooltip: "Sat, Dec 19 · No focus" (D-126 note). */
  noFocusTooltip: 'No focus',
  tooltipSeparator: ' · ',
  // The year arrows (D-123, D-132).
  /** A press on one, announced politely: "Showing 2025". */
  showing: 'Showing',
  previousYear: 'Previous year',
  nextYear: 'Next year',
  noEarlierYears: 'No earlier years',
  thisIsTheCurrentYear: 'This is the current year',
  noLaterYears: 'No later years',
} as const

// --- Loading (D-134) ---------------------------------------------------------

/** What the page reads from the session log to know whether it can say anything yet. */
export interface StatsLog {
  /** The session log's status: 'opening', 'ready', 'unavailable', 'stepped_aside', and so on. */
  readonly status: string
  readonly sessions: readonly SessionRecord[] | null
  /** True until the first read of the sessions has settled. */
  readonly sessionsPending: boolean
}

/**
 * Nothing to show yet but the title (D-134): the sessions aren't read and
 * the database is still opening, or it is open and the first read is under
 * way. "Stats can't be shown in this tab right now." shows only once the
 * database didn't open, the first read failed or the tab stepped aside, so
 * it never flashes at a normal load. As the Tags and Settings pages wait.
 */
export function statsPageLoading(log: StatsLog): boolean {
  return log.sessions === null && (log.status === 'opening' || (log.status === 'ready' && log.sessionsPending))
}

/** "1 day", "12 days", "0 days". */
export function daysText(days: number): string {
  return `${days} ${days === 1 ? STATS_WORDS.day : STATS_WORDS.daysUnit}`
}

// --- The numbers --------------------------------------------------------------

/** A number as shown and as screen readers hear it. */
export interface StatText {
  readonly label: string
  /** "1h 15m", "12 days", "84%". */
  readonly text: string
  /** "1 hour 15 minutes", "12 days", "no sessions yet". */
  readonly spoken: string
}

export interface TotalView extends StatText {
  readonly key: keyof PeriodTotals
}

const TOTAL_LABELS: { readonly [K in keyof PeriodTotals]: string } = {
  today: STATS_WORDS.today,
  week: STATS_WORDS.thisWeek,
  month: STATS_WORDS.thisMonth,
  year: STATS_WORDS.thisYear,
  allTime: STATS_WORDS.allTime,
}

/** One day of the Last 7 days chart (D-34, D-128, D-134). */
export interface ChartDayView {
  readonly date: string
  readonly isToday: boolean
  /** Under the bar: "Sun" … "Sat", and "Today" for the last. */
  readonly label: string
  /** "Sunday" … "Saturday", "Today": the chart is read as seven days with their times (D-128). */
  readonly spokenLabel: string
  /** Above the bar: "1h 35m", "0m". */
  readonly text: string
  /** "1 hour 35 minutes". */
  readonly spoken: string
  /** The bar's height, 0 to 1: the day's time over the larger of one hour and the week's busiest day. */
  readonly ratio: number
}

export interface ChartView {
  /** Seven days, oldest first, today last; days with no focus included. */
  readonly days: readonly ChartDayView[]
  /** Beside the title: "8h 20m total". */
  readonly totalText: string
  /** "8 hours 20 minutes total". */
  readonly totalSpoken: string
}

/** The bars' scale never goes under an hour, so a quiet week doesn't draw a 5-minute day full height (mockup, D-134). */
export const CHART_FLOOR_SECONDS = 60 * 60

export interface StreakView {
  readonly days: number
  readonly state: StreakState
  /** "12 days", "1 day", "0 days". */
  readonly text: string
  /** "Focus today to keep it going." while at risk; null while it is going or 0 (D-131). */
  readonly atRiskLine: string | null
  /** "Current streak, 11 days, at risk. Focus today to keep it going." (D-131), or "Current streak, 12 days". */
  readonly spoken: string
}

/** What the page shows once the sessions are read. */
interface ShownStats {
  /** Which sessions the numbers are of. The page doesn't use it: today.test.ts checks it, until slice R8 takes this file away. */
  readonly filter: { readonly filter: TagFilter }
  /** Focused seconds per local date of the sessions the filter keeps (D-127): the heat map's days (slice 15). */
  readonly dayTotals: DayTotals
  readonly totals: readonly TotalView[]
  readonly chart: ChartView
  readonly streak: StreakView
  readonly longestStreak: StatText
  readonly completionRate: StatText
  readonly countedSessions: StatText
}

/**
 * - `unreadable`: the sessions can't be read: only the title shows, and the line that says why (src/shell/troubleLine.ts).
 * - `empty`: no sessions at all, whatever the filter: every number at zero ("—" for the rate), and STATS_WORDS.empty under the title.
 * - `ready`: the page.
 */
export type StatsPageView =
  | { readonly state: 'unreadable' }
  | ({ readonly state: 'empty'; readonly message: string } & ShownStats)
  | ({ readonly state: 'ready'; readonly message: null } & ShownStats)

export interface StatsPageInput {
  /** The session log's checked sessions (D-135), or null while they can't be read. */
  readonly sessions: readonly SessionRecord[] | null
  /** The device's current local date, YYYY-MM-DD (the timer's view.today). */
  readonly today: string
  /** Which sessions count: on a tag's page those of that tag, whether or not the tags could ever be read (D-176). */
  readonly filter: TagFilter
  /** The tags in use, A–Z (D-102), or null while they can't be read. */
  readonly tags: readonly Tag[] | null
  /** The last list of tags in use read, for display only (D-106), or null if none was. */
  readonly lastReadTags: readonly Tag[] | null
}

function chartView(totals: ReturnType<typeof dayTotals>, today: string): ChartView {
  const week = lastSevenDays(totals, today)
  const scale = Math.max(CHART_FLOOR_SECONDS, ...week.map((day) => day.seconds))
  const weekSeconds = week.reduce((sum, day) => sum + day.seconds, 0)
  return {
    days: week.map((day) => {
      const weekday = weekdayOf(day.date)
      return {
        date: day.date,
        isToday: day.isToday,
        label: day.isToday ? STATS_WORDS.today : STATS_WORDS.shortDays[weekday],
        spokenLabel: day.isToday ? STATS_WORDS.today : STATS_WORDS.days[weekday],
        text: formatTotal(day.seconds),
        spoken: spokenTotal(day.seconds),
        ratio: day.seconds / scale,
      }
    }),
    totalText: `${formatTotal(weekSeconds)} ${STATS_WORDS.total}`,
    totalSpoken: `${spokenTotal(weekSeconds)} ${STATS_WORDS.total}`,
  }
}

/**
 * A streak as screen readers hear it, after `label`: "Current streak, 12
 * days", or while it is at risk "Current streak, 11 days, at risk. Focus today
 * to keep it going." (D-131). The pop-out says the same with the label
 * "Streak" (timerNumbers.ts, D-137).
 */
export function spokenStreak(label: string, days: number, state: StreakState): string {
  const spoken = `${label}, ${daysText(days)}`
  return state === 'at_risk' ? `${spoken}, ${STATS_WORDS.atRisk}. ${STATS_WORDS.keepItGoing}` : spoken
}

function streakView(days: number, state: StreakState): StreakView {
  return {
    days,
    state,
    text: daysText(days),
    atRiskLine: state === 'at_risk' ? STATS_WORDS.keepItGoing : null,
    spoken: spokenStreak(STATS_WORDS.currentStreak, days, state),
  }
}

/** The page's numbers from the sessions the filter keeps. */
function shownStats(sessions: readonly SessionRecord[], today: string, filter: TagFilter, tagIds: ReadonlySet<string>): ShownStats {
  const kept = filterSessions(sessions, filter, tagIds)
  const totals = dayTotals(kept)
  const period = periodTotals(totals, today)
  const { current, longest } = streaks(
    kept.map((session) => session.localDate),
    today,
  )
  const { counted, ratePercent } = completion(kept)
  const rate = ratePercent === null ? STATS_WORDS.noRate : `${ratePercent}%`
  return {
    filter: { filter },
    dayTotals: totals,
    totals: (Object.keys(TOTAL_LABELS) as (keyof PeriodTotals)[]).map((key) => ({
      key,
      label: TOTAL_LABELS[key],
      text: formatTotal(period[key]),
      spoken: spokenTotal(period[key]),
    })),
    chart: chartView(totals, today),
    streak: streakView(current.days, current.state),
    longestStreak: { label: STATS_WORDS.longestStreak, text: daysText(longest), spoken: daysText(longest) },
    completionRate: { label: STATS_WORDS.completionRate, text: rate, spoken: ratePercent === null ? STATS_WORDS.noRateSpoken : rate },
    countedSessions: { label: STATS_WORDS.countedSessions, text: String(counted), spoken: String(counted) },
  }
}

/**
 * Everything the Stats page shows (D-69). The filter applies to every number
 * on the page, streaks included (D-125); No tag covers sessions with no tag
 * and those whose tag isn't in use, judged by the tags in use, or while they
 * can't be read by the last list read (D-106).
 */
export function statsPageView({ sessions, today, filter, tags, lastReadTags }: StatsPageInput): StatsPageView {
  if (sessions === null) {
    return { state: 'unreadable' }
  }
  const tagIds = new Set((tags ?? lastReadTags ?? []).map((tag) => tag.id))
  const stats = shownStats(sessions, today, filter, tagIds)
  return sessions.length === 0 ? { state: 'empty', message: STATS_WORDS.empty, ...stats } : { state: 'ready', message: null, ...stats }
}
