import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { isNearEnd, type SessionDay, type SessionDays, sessionDays, type SessionDaysFrom, withNextMonth } from '../stats/sessionDays.ts'
import { useIsBehind } from '../shell/behind.ts'
import type { RowEditsSnapshot } from '../storage/rowEdits.ts'
import { useRowEdits } from '../storage/useRowEdits.ts'
import type { TaskTaken } from '../timer/timerStore.ts'
import { FinishedRows } from './FinishedRows.tsx'
import type { CardForRows } from './openRow.ts'
import { type FinishedHandle, type RowActions, rowWithFocus, useEscClosesRow, useOpenRow } from './useOpenRow.ts'
import './HistoryList.css'

/** The next month comes when the list's end is this near under the window: one window's height (D-183). */
const ONE_WINDOW_AHEAD = '100% 0px'

const NONE_JOINED: ReadonlySet<string> = new Set()
const NOTHING_TYPED: RowEditsSnapshot['typed'] = new Map()
const nothing = (): void => undefined

interface DayProps {
  readonly day: SessionDay
  readonly hasHours: boolean
  readonly typed: RowEditsSnapshot['typed']
  readonly open: string | null
  readonly card: CardForRows
  readonly actions: RowActions
}

/** One day: its heading with its total, heard as "Saturday, December 19, 30 minutes", and its rows. */
const Day = memo(function Day({ day, hasHours, typed, open, card, actions }: DayProps) {
  return (
    <section className="history-day">
      <h2 className="finished-heading history-day-heading">
        {/* In one piece: from two, a screen reader would get a space before the comma. */}
        <span className="visually-hidden">{day.total === null ? day.name : `${day.name}, ${day.total.spoken}`}</span>
        <span className="history-day-name" aria-hidden="true">
          {day.name}
        </span>
        {day.total !== null && (
          <span className="history-day-total" aria-hidden="true">
            {day.total.text}
          </span>
        )}
      </h2>
      <FinishedRows rows={day.rows} hasHours={hasHours} typed={typed} open={open} joined={NONE_JOINED} card={card} actions={actions} onDropped={nothing} />
    </section>
  )
})

/** The list as far as it has loaded, and what loads the next month. It starts over with the component. */
function useSessionDays(from: SessionDaysFrom): { readonly list: SessionDays; readonly loadNext: () => void } {
  const [last, setLast] = useState<SessionDays | null>(null)
  // Worked out during the render, as React advises for state that follows props. The same list unless something changed.
  const list = sessionDays(last, from)
  if (list !== last) {
    setLast(list)
  }
  const loadNext = useCallback(() => setLast((now) => (now === null ? now : withNextMonth(now))), [])
  return { list, loadNext }
}

export interface HistoryListProps {
  /** What the list is made from, with no sessions while they can't be shown. The same object until one of its parts changes. */
  readonly from: Omit<SessionDaysFrom, 'held'>
  readonly card: CardForRows
  /** It is there because an arrow was pressed, so it fades in. When the page opens it fades in with the page (D-183). */
  readonly fades: boolean
  /** Work on this again put a task on the card. */
  readonly onAgain: (taken: TaskTaken) => void
}

/**
 * Every finished session by day, about a month at a time (handoff 4.6; spec 5;
 * D-153, D-182, D-183). Display only (D-69): the days, their totals and what a
 * month is come from sessionDays.ts, and what the list on Today does with its
 * rows too from useOpenRow.ts. The next month loads as you scroll or move
 * focus towards the end.
 *
 * It is always in the page, also without any day. HistoryPage makes it anew to
 * start it over: after a press on an arrow, or on History in the sidebar.
 */
export const HistoryList = memo(function HistoryList({ from, card, fades, onAgain }: HistoryListProps) {
  const { snapshot, rows: edits } = useRowEdits()
  const { typed, held } = snapshot
  const { list, loadNext } = useSessionDays({ ...from, held })
  const { days, hasHours, older } = list
  const rows = useMemo(() => days.flatMap((day) => day.rows), [days])
  const listed = useMemo(() => rows.map(({ id }) => id), [rows])
  const handle = useRef<FinishedHandle>(null)
  const { open, actions, root, look } = useOpenRow({ ref: handle, edits, listed, known: from.sessions === null ? null : listed, onAgain })
  useEscClosesRow(handle, !useIsBehind())

  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (end.current === null) {
      return undefined
    }
    // Made anew with each month, so it looks again whether the end is still that near.
    const watch = new IntersectionObserver((seen) => seen.some((entry) => entry.isIntersecting) && loadNext(), { rootMargin: ONE_WINDOW_AHEAD })
    watch.observe(end.current)
    return () => watch.disconnect()
  }, [older, loadNext])

  // Held down, Tab gets to the end before a scroll is noticed.
  function loadForFocus(): void {
    if (older !== null && isNearEnd(rows, rowWithFocus())) {
      loadNext()
    }
  }
  useLayoutEffect(loadForFocus)

  function onFocus(): void {
    look()
    loadForFocus()
  }

  return (
    <div ref={root} className="history-list" data-fades={fades} onFocus={onFocus} onBlur={look}>
      {days.map((day) => {
        // Only the day it is about draws again.
        const has = (id: string | null): boolean => id !== null && day.rows.some((row) => row.id === id)
        return <Day key={day.date} day={day} hasHours={hasHours} typed={[...typed.keys()].some(has) ? typed : NOTHING_TYPED} open={has(open) ? open : null} card={card} actions={actions} />
      })}
      {older !== null && <div ref={end} />}
    </div>
  )
})
