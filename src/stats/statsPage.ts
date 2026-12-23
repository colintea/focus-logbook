/**
 * The Stats page's view (spec 5; D-125, D-127, D-128, D-130, D-131, D-134):
 * everything slice 14b draws, worked out from the session log's checked
 * sessions, today's local date, the chosen tag filter and the tags. A pure
 * function, like the other page modules, so these rules are tested here and
 * the page only renders (D-69). Every word the page shows is in STATS_WORDS.
 *
 * The heat map (slice 15) reads the same day totals, exposed as `dayTotals`;
 * its view is built in heatMapView.ts.
 */

import type { SessionRecord } from '../timer/session.ts'
import type { Tag } from '../timer/tags.ts'
import { completion } from './completion.ts'
import { weekdayOf } from './dates.ts'
import { type DayTotals, dayTotals, lastSevenDays, periodTotals, type PeriodTotals } from './dayTotals.ts'
import { ALL_TAGS, filterSessions, resolveTagFilter, type TagFilter } from './filter.ts'
import { type StreakState, streaks } from './streaks.ts'
import { formatTotal, spokenTotal } from './today.ts'

/** Every word of the Stats page (D-128, D-130, D-131, D-134), which is called History now (handoff 4.6). */
export const STATS_WORDS = {
  title: 'History',
  /** Under the title while there are no sessions at all, whatever the filter (D-134). */
  empty: 'Your stats fill in as you finish focus sessions of 15 minutes or more.',
  // The tag filter (D-130).
  allTags: 'All tags',
  noTag: 'No tag',
  /** A chosen tag whose name was never read (D-106), as the timer's pill says it. */
  unknownTag: 'Tag',
  /** The pill's accessible name starts with this: "Filter by tag: All tags" (it contains the visible words, D-108). */
  filterBy: 'Filter by tag',
  /** The picker's field: its placeholder and accessible name. */
  findTag: 'Find a tag',
  /** The picker's list. */
  list: 'Tags',
  /** All the picker shows while the tags can't be read (D-106, D-130). */
  tagsUnreadable: "Tags can't be read in this tab right now.",
  /** In place of the list when the typed text matches no tag; not an option, so Enter does nothing (D-130). */
  noMatch: 'No tags match',
  /** Read after the current choice's name: "AZ-104 study, current" (the eye gets it from the check). */
  current: 'current',
  /** A pick, announced politely: "Showing AZ-104 study". */
  showing: 'Showing',
  showingAll: 'Showing all tags',
  showingNoTag: 'Showing sessions with no tag',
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

// --- The tag filter (D-125, D-130) ------------------------------------------

/** One row of the filter's picker: All tags, a tag in use, or No tag. */
export interface FilterOption {
  /** 'all', 'none', or the tag's ID. */
  readonly key: string
  readonly filter: TagFilter
  readonly label: string
  /** The current choice: the check. */
  readonly current: boolean
  /** Its accessible name: the label, with ", current" for the current choice ("AZ-104 study, current"), as the timer's picker. */
  readonly name: string
}

export interface FilterView {
  /** The filter in effect, after resolveTagFilter: a deleted tag is back to All tags (D-125). The page keeps this one. */
  readonly filter: TagFilter
  /** The pill's words: "All tags", the tag's name, or "No tag". */
  readonly label: string
  /** A filter is chosen: the filled pill; for All tags, quiet secondary text (D-130). */
  readonly chosen: boolean
  /** The pill's accessible name, which contains its visible words (D-108): "Filter by tag: AZ-104 study". */
  readonly name: string
  /** What a pick of this filter is announced as: "Showing AZ-104 study". */
  readonly announcement: string
  /** All tags, the tags A–Z, then No tag. With no list of tags ever read, All tags alone. */
  readonly options: readonly FilterOption[]
  /** False while the tags can't be read: the picker shows only STATS_WORDS.tagsUnreadable (D-106, D-130). */
  readonly tagsReadable: boolean
}

/** What a pick is announced as (D-130): "Showing AZ-104 study", "Showing all tags", "Showing sessions with no tag". */
export function filterAnnouncement(filter: TagFilter, name: string): string {
  switch (filter.kind) {
    case 'all':
      return STATS_WORDS.showingAll
    case 'none':
      return STATS_WORDS.showingNoTag
    case 'tag':
      return `${STATS_WORDS.showing} ${name}`
  }
}

/** The filter's label: "All tags", "No tag", or the tag's name from the list shown ("Tag" if it isn't in it, D-106). */
function filterLabel(filter: TagFilter, shown: readonly Tag[]): string {
  switch (filter.kind) {
    case 'all':
      return STATS_WORDS.allTags
    case 'none':
      return STATS_WORDS.noTag
    case 'tag':
      return shown.find((tag) => tag.id === filter.tagId)?.name ?? STATS_WORDS.unknownTag
  }
}

function sameFilter(a: TagFilter, b: TagFilter): boolean {
  return a.kind === b.kind && (a.kind !== 'tag' || (b.kind === 'tag' && a.tagId === b.tagId))
}

/** The tags the filter works with: the tags in use, or while they can't be read, the last list read (display only, D-106); null if none was ever read. */
function tagsShown(tags: readonly Tag[] | null, lastReadTags: readonly Tag[] | null): readonly Tag[] | null {
  return tags ?? lastReadTags
}

/**
 * The filter in effect (D-125, D-130). With the tags read, a filter naming a
 * tag no longer in use (deleted here or in another tab) goes back to All
 * tags. While they can't be read, the current choice is kept as it is: the
 * last list read only names it (D-106). With no list ever read, nothing but
 * All tags can have been picked, so All tags.
 */
export function filterInEffect(filter: TagFilter, tags: readonly Tag[] | null, lastReadTags: readonly Tag[] | null): TagFilter {
  if (tags !== null) {
    return resolveTagFilter(filter, new Set(tags.map((tag) => tag.id)))
  }
  return lastReadTags === null ? ALL_TAGS : filter
}

/** The tag filter's pill, picker rows and announcement (D-130). */
export function filterView(filter: TagFilter, tags: readonly Tag[] | null, lastReadTags: readonly Tag[] | null): FilterView {
  const inEffect = filterInEffect(filter, tags, lastReadTags)
  const shown = tagsShown(tags, lastReadTags)
  const choices: { readonly key: string; readonly filter: TagFilter }[] =
    shown === null
      ? [{ key: 'all', filter: ALL_TAGS }]
      : [
          { key: 'all', filter: ALL_TAGS },
          ...shown.map((tag) => ({ key: tag.id, filter: { kind: 'tag', tagId: tag.id } as const })),
          { key: 'none', filter: { kind: 'none' } as const },
        ]
  const label = filterLabel(inEffect, shown ?? [])
  return {
    filter: inEffect,
    label,
    chosen: inEffect.kind !== 'all',
    name: `${STATS_WORDS.filterBy}: ${label}`,
    announcement: filterAnnouncement(inEffect, label),
    options: choices.map((choice) => {
      const optionLabel = filterLabel(choice.filter, shown ?? [])
      const current = sameFilter(choice.filter, inEffect)
      return { ...choice, label: optionLabel, current, name: current ? `${optionLabel}, ${STATS_WORDS.current}` : optionLabel }
    }),
    tagsReadable: tags !== null,
  }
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
  readonly filter: FilterView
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
  /** The filter the page holds; each visit starts at All tags (D-125). */
  readonly filter: TagFilter
  /** On a tag's page the filter is that tag, whether or not the tags could ever be read (D-176). */
  readonly onTagPage?: boolean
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
function shownStats(sessions: readonly SessionRecord[], today: string, filter: FilterView, tagIds: ReadonlySet<string>): ShownStats {
  const kept = filterSessions(sessions, filter.filter, tagIds)
  const totals = dayTotals(kept)
  const period = periodTotals(totals, today)
  const { current, longest } = streaks(
    kept.map((session) => session.localDate),
    today,
  )
  const { counted, ratePercent } = completion(kept)
  const rate = ratePercent === null ? STATS_WORDS.noRate : `${ratePercent}%`
  return {
    filter,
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
export function statsPageView({ sessions, today, filter, onTagPage = false, tags, lastReadTags }: StatsPageInput): StatsPageView {
  if (sessions === null) {
    return { state: 'unreadable' }
  }
  const shownFilter = filterView(filter, tags, lastReadTags)
  const view = onTagPage ? { ...shownFilter, filter } : shownFilter
  const tagIds = new Set((tagsShown(tags, lastReadTags) ?? []).map((tag) => tag.id))
  const stats = shownStats(sessions, today, view, tagIds)
  return sessions.length === 0 ? { state: 'empty', message: STATS_WORDS.empty, ...stats } : { state: 'ready', message: null, ...stats }
}
