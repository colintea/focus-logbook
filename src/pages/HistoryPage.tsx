import { type FocusEvent, memo, type ReactNode, type RefCallback, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { focusIsLost, focusPageTitle } from '../components/focus.ts'
import { HalfYearIcon, HistoryIcon } from '../components/icons.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { shownSessions } from '../shell/aroundCard.ts'
import type { TroubleLine } from '../shell/troubleLine.ts'
import { TroubleRow } from '../shell/TroubleRow.tsx'
import { HEAT_TOOLTIP_START, heatMapCell } from '../stats/heatGrid.ts'
import {
  HISTORY_WORDS,
  type HistoryArrow,
  type HistoryBar,
  historyDay,
  type HistoryHalf,
  historyHalf,
  type HistoryNumbers,
  historyNumbers,
  type HistoryPlace,
  historyPlace,
  historySentence,
  historySquare,
  type HistoryStep,
  type LinePart,
  sessionsToCount,
} from '../stats/history.ts'
import { STATS_WORDS } from '../stats/statsPage.ts'
import { useSessionLog } from '../storage/useSessionLog.ts'
import type { SessionRecord } from '../timer/session.ts'
import { useTimer } from '../timer/useTimer.ts'
import { heatDayElement } from './heatDayElement.ts'
import { HeatGrid } from './HeatGrid.tsx'
import { HistoryList } from './HistoryList.tsx'
import { useCardForRows } from './useCardForRows.ts'
import './HistoryPage.css'

// --- The sentence, the bars and the year's line -------------------------------------

/** A line's words, its numbers semibold. A time is heard in words: "3h 10m" as "3 hours 10 minutes". */
function Line({ parts }: { readonly parts: readonly LinePart[] }) {
  return parts.map((part, index) => {
    if (!part.strong) {
      return part.text
    }
    // A line's parts keep their places: the place is the key.
    return (
      <strong key={index}>
        {part.spoken === part.text ? (
          part.text
        ) : (
          <>
            <span aria-hidden="true">{part.text}</span>
            <span className="visually-hidden">{part.spoken}</span>
          </>
        )}
      </strong>
    )
  })
}

/** This week and the streak, with the reminder unless a line about trouble is there (D-159, D-182). */
const Sentence = memo(function Sentence({ numbers, hasTrouble }: { readonly numbers: HistoryNumbers; readonly hasTrouble: boolean }) {
  return (
    <p className="page-say">
      <Line parts={historySentence(numbers, hasTrouble)} />
    </p>
  )
})

/** The last 7 days (D-34, D-153, D-182): to a screen reader a list of seven days, "Friday, 1 hour 40 minutes". */
const Bars = memo(function Bars({ bars }: { readonly bars: readonly HistoryBar[] }) {
  return (
    <ol className="history-bars" aria-label={HISTORY_WORDS.lastSevenDays}>
      {bars.map((bar) => (
        <li key={bar.date} className="history-bar-day" data-today={bar.isToday}>
          <span className="visually-hidden">{bar.spoken}</span>
          {/* Two parts take a line each in a narrow window (HistoryPage.css). */}
          <span className="history-bar-time" data-parts={bar.time.length} aria-hidden="true">
            {bar.time.map((part, index) => (
              <span key={part}>{index === 0 ? part : ` ${part}`}</span>
            ))}
          </span>
          <span className="history-bar" data-empty={bar.isEmpty} style={{ height: `${bar.height}px` }} />
          <span aria-hidden="true">{bar.label}</span>
        </li>
      ))}
    </ol>
  )
})

// --- The grid and its arrows ----------------------------------------------------------

/** The heading, which names the grid. */
const HEADING_ID = 'history-half-year'

/** The ref of what can leave the page with focus in it (useFocusHeld): its cleanup runs while it is still there. */
type HoldFocus = RefCallback<HTMLElement>

interface ArrowProps {
  readonly direction: 'earlier' | 'later'
  readonly arrow: HistoryArrow
  readonly onStep: (to: HistoryStep) => void
}

/** An arrow (D-153, D-182): its tooltip, which describes it too, says where it goes. At the end it is greyed but focusable, says why, and does nothing. */
function Arrow({ direction, arrow, onStep }: ArrowProps) {
  const tooltipId = `history-${direction}-tooltip`
  const { goesTo } = arrow
  return (
    <button
      type="button"
      className="history-arrow has-tooltip"
      aria-label={arrow.name}
      aria-describedby={tooltipId}
      aria-disabled={goesTo === null ? true : undefined}
      onClick={() => goesTo !== null && onStep(goesTo)}
    >
      <HalfYearIcon direction={direction} />
      <span id={tooltipId} className="tooltip tooltip-end" aria-hidden="true">
        {arrow.tooltip}
      </span>
    </button>
  )
}

export interface HalfYearProps {
  readonly half: HistoryHalf
  readonly onStep: (to: HistoryStep) => void
  readonly holdFocus?: HoldFocus
}

/**
 * Half a year (D-153, D-182): its heading, the arrows, the grid with its
 * months, and the year's line. What it shows comes from history.ts, the grid
 * itself is HeatGrid.tsx; this component keeps the grid's day and its tooltip.
 *
 * Focus is never lost with a day (spec 5, 6.8). A day that has focus can leave
 * the grid, or go blank: the oldest week goes at the start of a Sunday, and a
 * day dated ahead goes blank when its session is deleted. Focus then goes to
 * the day the grid starts on. By that time the browser may have dropped it, or
 * React may have kept it on the same element, which stands for another day
 * now (historySquare), so the page goes by the day it knows had it.
 */
export const HalfYear = memo(function HalfYear({ half, onStep, holdFocus }: HalfYearProps) {
  const [kept, setKept] = useState<string | null>(null)
  const [tip, setTip] = useState(HEAT_TOOLTIP_START)
  const grid = useRef<HTMLDivElement>(null)
  /** The day that has focus, or null while something else does. */
  const focused = useRef<string | null>(null)

  useLayoutEffect(() => {
    const day = focused.current
    if (day === null || heatMapCell(half, day)?.focusable === true) {
      return
    }
    focused.current = null
    if (focusIsLost() || (grid.current?.contains(document.activeElement) ?? false)) {
      setKept(half.startDay)
      heatDayElement(grid.current, half.startDay)?.focus({ preventScroll: true })
      // Focus may have been on that element already, for the day it was before: then no event says so.
      focused.current = half.startDay
    }
  }, [half])

  function onFocus(event: FocusEvent<HTMLDivElement>): void {
    focused.current = event.target.dataset.date ?? null
  }

  function onBlur(event: FocusEvent<HTMLDivElement>): void {
    // Still the page's active element when another window comes to the front: the day keeps focus.
    if (event.target !== document.activeElement) {
      focused.current = null
    }
  }

  function onArrow(to: HistoryStep): void {
    setKept(null)
    setTip(HEAT_TOOLTIP_START)
    onStep(to)
  }

  return (
    <section className="history-half" aria-labelledby={HEADING_ID}>
      <div className="history-head">
        <h2 id={HEADING_ID} className="history-heading">
          {half.heading}
        </h2>
        {half.arrows !== null && (
          <div ref={holdFocus} className="history-arrows">
            <Arrow direction="earlier" arrow={half.arrows.earlier} onStep={onArrow} />
            <Arrow direction="later" arrow={half.arrows.later} onStep={onArrow} />
          </div>
        )}
      </div>
      <div className="history-weeks" onFocus={onFocus} onBlur={onBlur}>
        <div className="history-months" aria-hidden="true">
          {half.months.map((month) => (
            <span key={month.column} style={{ gridColumn: month.column + 1 }}>
              {month.text}
            </span>
          ))}
        </div>
        <HeatGrid view={half} day={historyDay(kept, half)} onDay={setKept} tip={tip} onTip={setTip} grid={grid} className="history-grid" labelledBy={HEADING_ID} keyOf={historySquare} />
      </div>
      <p className="history-year">
        <Line parts={half.yearLine} />
      </p>
    </section>
  )
})

// --- The page --------------------------------------------------------------------------

export interface HistoryContentProps {
  /** The line about trouble under the title (TroubleRow), or none. */
  readonly trouble?: ReactNode
  /** `trouble` says something, so the empty page's own line and the streak's reminder don't show too: only one at a time (spec 6.10). */
  readonly hasTrouble?: boolean
  /** The sessions are read, and there are none at all. */
  readonly isEmpty: boolean
  /** The numbers, or null while there are none to show: before the first session, or while the sessions can't be read. */
  readonly shown: { readonly numbers: HistoryNumbers; readonly half: HistoryHalf } | null
  readonly onStep: (to: HistoryStep) => void
  readonly holdFocus?: HoldFocus
  /** The sessions by day (HistoryList). It says itself when it has none. */
  readonly list?: ReactNode
  /** What the page's status region reads out: the half year an arrow went to. */
  readonly spoken: string
}

/** What the page shows in each state (handoff 4.6, 4.13; D-182): the title and the line about trouble always, then the page's one line, or its numbers and the sessions by day. */
export function HistoryContent({ trouble, hasTrouble = false, isEmpty, shown, onStep, holdFocus, list, spoken }: HistoryContentProps) {
  return (
    <div className="history">
      <PageHeader title={STATS_WORDS.title} icon={<HistoryIcon size={26} />} />
      {trouble}
      {isEmpty && !hasTrouble && <p className="page-say">{HISTORY_WORDS.empty}</p>}
      {shown !== null && (
        <div ref={holdFocus}>
          <Sentence numbers={shown.numbers} hasTrouble={hasTrouble} />
          <Bars bars={shown.numbers.bars} />
          <HalfYear half={shown.half} onStep={onStep} holdFocus={holdFocus} />
        </div>
      )}
      {list}

      {/* Always in the page, so each half year is read out when it appears. */}
      <p className="visually-hidden" role="status">
        {spoken}
      </p>
    </div>
  )
}

/**
 * Keeps focus from being lost with what had it (spec 6.8, D-182): what can go
 * gets the ref this returns, and focus that went with it moves to the page's
 * title.
 */
function useFocusHeld(): HoldFocus {
  const wentAway = useRef(false)
  useLayoutEffect(() => {
    if (wentAway.current) {
      wentAway.current = false
      if (focusIsLost()) {
        focusPageTitle()
      }
    }
  })
  return useCallback(
    (element: HTMLElement) => () => {
      if (element.contains(document.activeElement)) {
        wentAway.current = true
      }
    },
    [],
  )
}

/** The page's numbers, worked out again only when the date or a session's times change. */
function useHistoryNumbers(sessions: readonly SessionRecord[] | null, today: string): HistoryNumbers | null {
  const [last, setLast] = useState<readonly SessionRecord[] | null>(null)
  const counted = sessionsToCount(last, sessions)
  if (counted !== last) {
    setLast(counted)
  }
  return useMemo(() => (counted === null ? null : historyNumbers(counted, today)), [counted, today])
}

export interface HistoryPageProps {
  readonly trouble: TroubleLine | null
  /** Work on this again put a task on the card: Today opens (Shell.tsx). */
  readonly onAgain: () => void
}

/**
 * History (handoff 4.6; spec 5; D-153, D-159, D-181 to D-183): this week in a
 * sentence, the last 7 days, half a year of days, the year in a line, and every
 * session by day. Display only (D-69): every number and word comes from
 * history.ts and sessionDays.ts; this component renders them, keeps the half
 * year shown, and moves keyboard focus.
 *
 * It stays current without a reload: the session log reads the sessions again
 * when any tab saves, changes or deletes one, and the timer's view gives
 * today's date. The numbers are worked out only when one of those changes, not
 * at each second of a running timer nor for each letter in a note, and a press
 * on an arrow works out only the half year.
 */
export function HistoryPage({ trouble, onAgain }: HistoryPageProps) {
  const log = useSessionLog()
  const { tags, lastReadTags } = log
  const sessions = shownSessions(log)
  const today = useTimer().snapshot.view.today
  // Each visit starts at the latest half year, a press on History in the sidebar while it shows too.
  const visit = useLocation().key
  const [lastPlace, setPlace] = useState<HistoryPlace | null>(null)
  const { back, presses } = historyPlace(lastPlace, visit)
  const numbers = useHistoryNumbers(sessions, today)
  const shown = useMemo(() => (numbers === null ? null : { numbers, half: historyHalf(numbers, today, back) }), [numbers, today, back])

  // Each press on an arrow is read out, also when it repeats the last one. A heading that changes by itself isn't.
  const [announced, setAnnounced] = useState({ text: '', count: 0 })
  const spoken = useStatusRegion(announced.text, announced.count)
  const onStep = useCallback(
    (to: HistoryStep) => {
      setPlace((last) => ({ visit, back: to.back, presses: historyPlace(last, visit).presses + 1 }))
      setAnnounced((last) => ({ text: to.spoken, count: last.count + 1 }))
    },
    [visit],
  )
  const holdFocus = useFocusHeld()

  const card = useCardForRows()
  // Start times as the browser writes them (D-175).
  const from = useMemo(
    () => ({ sessions, today, tags, lastReadTags, locale: undefined, totals: numbers?.totals ?? null, place: shown?.half.back ?? null, newest: shown?.half.newest ?? null }),
    [sessions, today, tags, lastReadTags, numbers, shown],
  )

  return (
    <HistoryContent
      trouble={<TroubleRow line={trouble} />}
      hasTrouble={trouble !== null}
      isEmpty={sessions !== null && numbers === null}
      shown={shown}
      onStep={onStep}
      holdFocus={holdFocus}
      // Keyed, so it starts over with each press on an arrow or on History: one month, and no open row (D-183).
      list={<HistoryList key={`${visit} ${presses}`} from={from} card={card} fades={presses > 0} onAgain={onAgain} />}
      spoken={spoken}
    />
  )
}
