import { type ReactNode, type Ref, type RefObject, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { HistoryIcon, TagPageIcon } from '../components/icons.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { ALL_TAGS, type TagFilter } from '../stats/filter.ts'
import { type HeatYearPick, heatMapView } from '../stats/heatMapView.ts'
import { currentFilterPicker, type FilterPicker, type FilterPickerEvent, type FilterPickerFocus, filterPickerStep, filterPickerView, type FilterPickerView } from '../stats/filterPicker.ts'
import {
  type ChartView,
  type FilterView,
  filterView,
  STATS_WORDS,
  type StatsPageView,
  type StatText,
  type StreakView,
  statsPageLoading,
  statsPageView,
  type TotalView,
} from '../stats/statsPage.ts'
import { shownSessions } from '../shell/aroundCard.ts'
import type { TroubleLine } from '../shell/troubleLine.ts'
import { TroubleRow } from '../shell/TroubleRow.tsx'
import { useSessionLog, useSessionLogSource } from '../storage/useSessionLog.ts'
import type { PickerListEvent } from '../timer/pickerList.ts'
import { useTimer } from '../timer/useTimer.ts'
import { StatsHeatMap } from './StatsHeatMap.tsx'
import { type PickerIds, PickerPanel, PickerPill, type PickerWords } from './TagPicker.tsx'
import './StatsPage.css'

// --- The tag filter (D-130) -------------------------------------------------

/** The Stats filter's own ids: the timer's picker keeps its own (D-130). */
const FILTER_IDS: PickerIds = {
  panel: 'stats-filter-picker',
  list: 'stats-filter-list',
  message: 'stats-filter-message',
  option: (key) => `stats-filter-option-${key}`,
}

const FILTER_WORDS: PickerWords = {
  dialog: STATS_WORDS.filterBy,
  field: STATS_WORDS.findTag,
  list: STATS_WORDS.list,
  unreadable: STATS_WORDS.tagsUnreadable,
  currentRowName: (label) => `${label}, ${STATS_WORDS.current}`,
}

export interface FilterControlProps {
  readonly filter: FilterView
  /** What the open picker shows, or null while it is closed. */
  readonly picker: FilterPickerView | null
  readonly pill: Ref<HTMLButtonElement>
  readonly panel: RefObject<HTMLDivElement | null>
  readonly field: Ref<HTMLInputElement>
  readonly onOpen: () => void
  readonly onEvent: (event: PickerListEvent) => void
}

/**
 * The tag filter at the right of the title (D-130): the timer's tag pill
 * with a chevron, "All tags" in quiet text or the chosen name in a filled
 * pill, and the timer's picker without Create, right-aligned under it.
 * Neither counts as a timer control (no data-timer-control).
 */
export function FilterControl({ filter, picker, pill, panel, field, onOpen, onEvent }: FilterControlProps) {
  return (
    <div className="stats-filter">
      <PickerPill
        ref={pill}
        className="stats-filter-pill"
        chosen={filter.chosen}
        text={filter.label}
        name={filter.name}
        open={picker !== null}
        controls={FILTER_IDS.panel}
        timerControl={false}
        chevron
        onOpen={onOpen}
      />
      {picker !== null && (
        <PickerPanel
          ids={FILTER_IDS}
          words={FILTER_WORDS}
          className="stats-filter-picker"
          timerControl={false}
          view={picker}
          onEvent={onEvent}
          root={panel}
          field={field}
        />
      )}
    </div>
  )
}

// --- The numbers ----------------------------------------------------------------

/** A number as shown, hidden from screen readers, with its spoken form in its place: "1h 15m" is read "1 hour 15 minutes" (D-134). */
function Spoken({ text, spoken }: { readonly text: string; readonly spoken: string }) {
  return (
    <>
      <span aria-hidden="true">{text}</span>
      <span className="visually-hidden">{spoken}</span>
    </>
  )
}

/** The totals row (spec 5): each total read with its label, "Today, 1 hour 15 minutes" (D-134). */
export function StatsTotals({ totals }: { readonly totals: readonly TotalView[] }) {
  return (
    <section className="stats-totals" aria-label={STATS_WORDS.totals}>
      {totals.map((total) => (
        <div key={total.key} className="stats-total">
          <p className="stats-total-label">{total.label}</p>
          <p className="stats-total-value">
            <Spoken text={total.text} spoken={total.spoken} />
          </p>
        </div>
      ))}
    </section>
  )
}

const CHART_TITLE_ID = 'stats-last-seven-days'

/** The tallest bar, in px: the 150 px plot less the time above it (D-134). */
export const CHART_BAR_MAX_PX = 118

/**
 * True while the element's content is wider than its box, so it scrolls
 * sideways: measured now and whenever the box changes size (D-128).
 */
function useScrollsSideways(box: RefObject<HTMLElement | null>): boolean {
  const [scrolls, setScrolls] = useState(false)
  useLayoutEffect(() => {
    const element = box.current
    if (element === null || typeof ResizeObserver === 'undefined') {
      return undefined
    }
    const measure = (): void => setScrolls(element.scrollWidth > element.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [box])
  return scrolls
}

/**
 * Last 7 days (spec 5; D-34, D-37, D-128, D-134): seven fixed columns, today
 * last, drawn with the app's own HTML. Screen readers get a list of seven
 * days with their times, "Sunday, 1 hour 35 minutes" … "Today, 25 minutes",
 * and the week's total once. Below its width the chart scrolls inside its
 * box, which is then a Tab stop named by the heading, so the keyboard can
 * scroll it; at full width it is no Tab stop (D-128).
 */
export function StatsChart({ chart }: { readonly chart: ChartView }) {
  const box = useRef<HTMLDivElement>(null)
  const scrolls = useScrollsSideways(box)
  return (
    <section className="stats-chart-section">
      <div className="stats-chart-head">
        <h2 id={CHART_TITLE_ID} className="stats-section-title">
          {STATS_WORDS.lastSevenDays}
        </h2>
        <p className="stats-chart-total">
          <Spoken text={chart.totalText} spoken={chart.totalSpoken} />
        </p>
      </div>
      <div
        ref={box}
        className="stats-chart-box"
        role={scrolls ? 'group' : undefined}
        aria-labelledby={scrolls ? CHART_TITLE_ID : undefined}
        tabIndex={scrolls ? 0 : undefined}
      >
        <ol className="stats-chart" aria-labelledby={CHART_TITLE_ID}>
          {chart.days.map((day) => (
            <li key={day.date} className="stats-chart-day" data-today={day.isToday}>
              <span className="visually-hidden">{`${day.spokenLabel}, ${day.spoken}`}</span>
              <span className="stats-chart-plot" aria-hidden="true">
                <span className="stats-chart-time">{day.text}</span>
                {day.ratio > 0 && <span className="stats-chart-bar" style={{ height: `${day.ratio * CHART_BAR_MAX_PX}px` }} />}
              </span>
              <span className="stats-chart-label" aria-hidden="true">
                {day.label}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

/** One row of the streak list: its label, and its value read in its spoken form. */
function StatRow({ stat }: { readonly stat: StatText }) {
  return (
    <div className="stats-streak-row">
      <span className="stats-streak-label">{stat.label}</span>
      <span className="stats-streak-value">
        <Spoken text={stat.text} spoken={stat.spoken} />
      </span>
    </div>
  )
}

export interface StatsStreaksProps {
  readonly streak: StreakView
  readonly longestStreak: StatText
  readonly completionRate: StatText
  readonly countedSessions: StatText
}

/**
 * The streak list (spec 5; D-127, D-131, D-134). The current streak's row is
 * read once, as its sentence ("Current streak, 11 days, at risk. Focus today
 * to keep it going."), and nothing visible in it is read; its number is in
 * the accent while the streak is going or at risk, in primary text at 0.
 */
export function StatsStreaks({ streak, longestStreak, completionRate, countedSessions }: StatsStreaksProps) {
  return (
    <section className="stats-streaks" aria-label={STATS_WORDS.streaksAndCompletion}>
      <div className="stats-streak-row">
        <span className="visually-hidden">{streak.spoken}</span>
        <span className="stats-streak-label" aria-hidden="true">
          {STATS_WORDS.currentStreak}
        </span>
        <span className="stats-streak-value" aria-hidden="true">
          <span className="stats-streak-current" data-state={streak.state}>
            {streak.text}
          </span>
          {streak.atRiskLine !== null && <span className="stats-at-risk">{streak.atRiskLine}</span>}
        </span>
      </div>
      <StatRow stat={longestStreak} />
      <StatRow stat={completionRate} />
      <StatRow stat={countedSessions} />
    </section>
  )
}

// --- The page -----------------------------------------------------------------

export interface StatsPageContentProps {
  /** On a tag's page, the tag's name, which is the title; otherwise the page is History. */
  readonly tagName?: string
  /** Nothing to show yet but the title (statsPageLoading). */
  readonly loading: boolean
  readonly view: StatsPageView
  /** The line about trouble under the title (TroubleRow), or none. */
  readonly trouble?: ReactNode
  /** `trouble` says something, so the empty page's own line doesn't show too: only one at a time (spec 6.10). */
  readonly hasTrouble?: boolean
  /** The tag filter, shown with the numbers; none on a tag's page. */
  readonly filter: ReactNode
  /** The heat map, under the chart and the streak list (slice 15). */
  readonly heatMap: ReactNode
  /** What the page's status region reads out: each pick of the filter (D-130) and each year shown (D-123). */
  readonly spoken: string
}

/**
 * What the page shows in each state (D-128, D-134, D-176): only the title
 * while loading, or while the sessions can't be read; otherwise the title
 * with the filter, the empty line when there are no sessions, the totals,
 * Last 7 days, the streak list and the heat map. The line about trouble is
 * right under the title in every state.
 */
export function StatsPageContent({ tagName, loading, view, trouble, hasTrouble = false, filter, heatMap, spoken }: StatsPageContentProps) {
  const shown = loading || view.state === 'unreadable' ? null : view
  return (
    <div className="stats-page">
      <div>
        <PageHeader title={tagName ?? STATS_WORDS.title} icon={tagName === undefined ? <HistoryIcon size={26} /> : <TagPageIcon size={26} />}>
          {shown !== null && filter}
        </PageHeader>
        {trouble}
        {shown?.state === 'empty' && !hasTrouble && <p className="stats-empty">{shown.message}</p>}
      </div>

      {shown !== null && (
        <>
          <StatsTotals totals={shown.totals} />
          <div className="stats-row">
            <StatsChart chart={shown.chart} />
            <StatsStreaks
              streak={shown.streak}
              longestStreak={shown.longestStreak}
              completionRate={shown.completionRate}
              countedSessions={shown.countedSessions}
            />
          </div>
          {heatMap}
        </>
      )}

      {/* Always in the page, so each message is read out when it appears. */}
      <p className="visually-hidden" role="status">
        {spoken}
      </p>
    </div>
  )
}

/** A tag's page: the tag, with its name now, or while the tags can't be read the name last read, else "Tag". */
export interface StatsPageTag {
  readonly tagId: string
  readonly name: string
}

export interface StatsPageProps {
  readonly tag?: StatsPageTag
  /** What is wrong, in one line under the title (troubleLine.ts), or null. The shell reads it out. */
  readonly trouble: TroubleLine | null
}

/**
 * The old Stats page (spec 5; D-125, D-127, D-128, D-130, D-131, D-134), which
 * is History, and with `tag` that tag's page until slice R7: the same numbers
 * the filter gives for it, with no filter to change them, whether or not the
 * tags can be read (D-176). Display only (D-69): every number and word comes from statsPage.ts, the filter's
 * picker from filterPicker.ts; this component renders them, holds the chosen
 * filter (each visit starts at All tags, D-125) and moves keyboard focus.
 *
 * It stays current without a reload: the session log reads the sessions
 * again when any tab saves one, and the timer's view gives today's date, so
 * a new session and a date change both arrive as new inputs. The view is
 * worked out only when one of them changes, not at each second of a running
 * timer.
 */
export function StatsPage({ tag, trouble }: StatsPageProps) {
  const log = useSessionLog()
  const { getSnapshot: logSnapshot, subscribe: subscribeLog } = useSessionLogSource()
  const today = useTimer().snapshot.view.today
  const [picked, setFilter] = useState<TagFilter>(ALL_TAGS)
  const tagId = tag?.tagId
  const filter = useMemo<TagFilter>(() => (tagId === undefined ? picked : { kind: 'tag', tagId }), [tagId, picked])
  const { tags, lastReadTags } = log
  const sessions = shownSessions(log)
  const onTagPage = tagId !== undefined
  const view = useMemo(
    () => statsPageView({ sessions, today, filter, onTagPage, tags, lastReadTags }),
    [sessions, today, filter, onTagPage, tags, lastReadTags],
  )
  const loading = statsPageLoading(log)

  // Each pick and each year shown, read out even when it repeats the last (D-109, D-123, D-130).
  const [announced, setAnnounced] = useState({ text: '', count: 0 })
  const spoken = useStatusRegion(announced.text, announced.count)

  // The heat map's year: null follows the current year; a year picked with an arrow stays (D-123).
  // Its view changes only with the page's view (the same inputs) or the year, never at a timer tick or a key move.
  const [heatYear, setHeatYear] = useState<number | null>(null)
  const heatMap = useMemo(
    () => (sessions === null || view.state === 'unreadable' ? null : heatMapView({ sessions, totals: view.dayTotals, today, yearShown: heatYear })),
    [view, sessions, today, heatYear],
  )
  const onHeatYear = useCallback((pick: HeatYearPick) => {
    setHeatYear(pick.yearShown)
    setAnnounced((last) => ({ text: pick.announcement, count: last.count + 1 }))
  }, [])

  const [storedPicker, setStoredPicker] = useState<FilterPicker | null>(null)
  // The latest picker and filter, for an event or a change that comes before React re-renders.
  const latestPicker = useRef<FilterPicker | null>(null)
  const latestFilter = useRef<TagFilter>(ALL_TAGS)
  const pill = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const pendingFocus = useRef<FilterPickerFocus | null>(null)

  /** The filter's view as it is right now: the filter as last picked, the tags as last heard from the session log. */
  function filterNow(): FilterView {
    const snapshot = logSnapshot()
    return filterView(latestFilter.current, snapshot.tags, snapshot.lastReadTags)
  }

  function setPicker(next: FilterPicker | null): void {
    if (next !== latestPicker.current) {
      latestPicker.current = next
      setStoredPicker(next)
    }
  }

  /** Runs a press on the pill, a key or a press in the picker: its next state, the filter to show, and where focus goes. */
  function dispatch(event: FilterPickerEvent): void {
    const result = filterPickerStep(latestPicker.current, event, filterNow())
    setPicker(result.picker)
    if (result.focus !== null) {
      pendingFocus.current = result.focus
    }
    const { command } = result
    if (command !== null) {
      latestFilter.current = command.filter
      setFilter(command.filter)
      setAnnounced((last) => ({ text: command.announcement, count: last.count + 1 }))
    }
  }

  // Whenever the session log changes: a change to the tags in another tab
  // refreshes the open list, and if the tags stop being readable a picker
  // with a list closes with no change, focus going to the pill if it was
  // inside (D-130, as the timer's, D-107); so does one whose page can no
  // longer show its numbers. Decided now, while the picker is still in the page.
  const onLogChange = useEffectEvent(() => {
    const before = latestPicker.current
    const now = shownSessions(logSnapshot()) === null ? null : currentFilterPicker(before, filterNow())
    if (before !== null && now === null && (panel.current?.contains(document.activeElement) ?? false)) {
      pendingFocus.current = 'pill'
    }
    setPicker(now)
  })
  useEffect(() => subscribeLog(() => onLogChange()), [subscribeLog])

  useEffect(() => {
    const target = pendingFocus.current
    pendingFocus.current = null
    if (target === 'pill') {
      pill.current?.focus()
    } else if (target === 'field') {
      field.current?.focus()
    } else if (target === 'picker') {
      panel.current?.focus()
    }
  })

  const picker = view.state === 'unreadable' ? null : currentFilterPicker(storedPicker, view.filter)
  return (
    <StatsPageContent
      tagName={tag?.name}
      loading={loading}
      view={view}
      trouble={<TroubleRow line={trouble} />}
      hasTrouble={trouble !== null}
      spoken={spoken}
      heatMap={heatMap === null ? null : <StatsHeatMap view={heatMap} onYear={onHeatYear} />}
      filter={
        view.state === 'unreadable' || tag !== undefined ? null : (
          <FilterControl
            filter={view.filter}
            picker={picker === null ? null : filterPickerView(picker, view.filter)}
            pill={pill}
            panel={panel}
            field={field}
            onOpen={() => dispatch({ type: 'open' })}
            onEvent={dispatch}
          />
        )
      }
    />
  )
}
