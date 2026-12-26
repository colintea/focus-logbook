import { type Dispatch, type FocusEvent, type KeyboardEvent, type PointerEvent, type RefObject, type SetStateAction, useEffect, useLayoutEffect, useRef } from 'react'
import { canHover } from '../components/canHover.ts'
import {
  type HeatDays,
  type HeatTooltipEvent,
  type HeatTooltipState,
  HOVER_SETTLE_MS,
  heatMapCell,
  heatMapKey,
  heatTooltipDay,
  heatTooltipPlace,
  heatTooltipStep,
  heatTooltipWaiting,
  isHeatMapKey,
} from '../stats/heatGrid.ts'
import { heatDayElement } from './heatDayElement.ts'
import './HeatGrid.css'

function hidePopover(element: HTMLElement): void {
  if (element.matches(':popover-open')) {
    element.hidePopover()
  }
}

export interface HeatGridProps {
  readonly view: HeatDays
  /** The grid's day, its one Tab stop, or null for none. */
  readonly day: string | null
  /** Another day was moved to, or got focus: it becomes the grid's day. */
  readonly onDay: (date: string) => void
  /** The tooltip's state, which the owner keeps, so a press on an arrow can put it away. */
  readonly tip: HeatTooltipState
  readonly onTip: Dispatch<SetStateAction<HeatTooltipState>>
  readonly grid: RefObject<HTMLDivElement | null>
  /** The box the grid scrolls in, if it does: a day out of its view has no tooltip. */
  readonly frame?: RefObject<HTMLElement | null>
  readonly className: string
  /** The grid's name, or the id of what names it. */
  readonly label?: string
  readonly labelledBy?: string
  /** What tells a square from the others in its row: two days with the same one share an element, one after the other. */
  readonly keyOf: (date: string) => string | number
}

/**
 * A grid of days (spec 5; D-124, D-126, D-134): History's half year
 * (HistoryPage.tsx), and until slice R8 the old year on a tag's page
 * (StatsHeatMap.tsx). Display only (D-69): the days, their names, the keys and
 * the tooltip's rules come from heatGrid.ts; this component draws them and
 * moves focus. Its owner keeps the grid's day.
 *
 * It is one ARIA grid, seven rows of weekdays with a column per week, drawn
 * as rows. Focus uses a roving tabindex: the grid's day is the one Tab stop,
 * and a key moves real focus to the next day, so the browser's own
 * focus-visible draws the ring and scrolls nothing it shouldn't. A press on a
 * day would focus it, so a mouse press in the grid is stopped: a click changes
 * nothing.
 *
 * The tooltip is one element in the top layer (popover="manual"), placed from
 * the day's rectangle, so nothing around the grid can cut it off.
 */
export function HeatGrid({ view, day, onDay, tip, onTip, grid, frame, className, label, labelledBy, keyOf }: HeatGridProps) {
  const tipDay = heatTooltipDay(tip, day)
  const tipCell = tipDay === null ? null : heatMapCell(view, tipDay)
  const tipText = tipCell !== null && tipCell.focusable ? tipCell.tooltip : null
  const tooltip = useRef<HTMLDivElement>(null)

  const dispatchTip = (event: HeatTooltipEvent): void => onTip((state) => heatTooltipStep(state, event))

  // A hover moves the tooltip only once the pointer settles (heatGrid.ts).
  useEffect(() => {
    if (!heatTooltipWaiting(tip)) {
      return undefined
    }
    const timeout = window.setTimeout(() => onTip((state) => heatTooltipStep(state, { type: 'settle' })), HOVER_SETTLE_MS)
    return () => window.clearTimeout(timeout)
  }, [tip, onTip])

  // The tooltip: shown for its day, placed from its rectangle, following any scroll, and the day itself when a new week moves it a column.
  useLayoutEffect(() => {
    const element = tooltip.current
    if (element === null) {
      return undefined
    }
    if (tipDay === null || tipText === null) {
      hidePopover(element)
      return undefined
    }
    const place = (): void => {
      const cell = heatDayElement(grid.current, tipDay)
      if (cell === null) {
        hidePopover(element)
        return
      }
      const square = cell.getBoundingClientRect()
      const box = frame?.current
      if (box !== null && box !== undefined) {
        const seen = box.getBoundingClientRect()
        if (square.left < seen.left || square.right > seen.left + box.clientWidth) {
          hidePopover(element)
          return
        }
      }
      if (!element.matches(':popover-open')) {
        element.showPopover()
      }
      const size = element.getBoundingClientRect()
      const { left, top } = heatTooltipPlace(square, size, document.documentElement.clientWidth)
      element.style.left = `${left}px`
      element.style.top = `${top}px`
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [view, tipDay, tipText, grid, frame])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return
    }
    if (event.key === 'Escape') {
      dispatchTip({ type: 'escape' })
      return
    }
    if (!isHeatMapKey(event.key)) {
      return
    }
    // The grid's keys never scroll the page, even when they don't move.
    event.preventDefault()
    const next = heatMapKey(view, day, event.key)
    if (next === null) {
      return
    }
    onDay(next)
    dispatchTip({ type: 'key_move' })
    const cell = heatDayElement(grid.current, next)
    cell?.focus({ preventScroll: true })
    cell?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  function onFocus(event: FocusEvent<HTMLDivElement>): void {
    // A day that gets focus becomes the grid's day (a Tab in, a key move), so a date change at midnight leaves it there.
    const date = event.target instanceof HTMLElement ? event.target.dataset.date : undefined
    if (date !== undefined) {
      onDay(date)
    }
    dispatchTip({ type: 'focus', keyboard: event.target.matches(':focus-visible') })
  }

  function onBlur(event: FocusEvent<HTMLDivElement>): void {
    if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
      dispatchTip({ type: 'blur' })
    }
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>): void {
    if (!canHover(event)) {
      return
    }
    // Only a day that can be focused has a tooltip; a blank day counts as no day.
    const date = event.target instanceof Element ? (event.target.closest<HTMLElement>('.heat-day')?.dataset.date ?? null) : null
    if (date !== tip.pointer) {
      dispatchTip(date === null ? { type: 'pointer_none' } : { type: 'pointer_day', date })
    }
  }

  function onPointerLeave(event: PointerEvent<HTMLDivElement>): void {
    if (canHover(event) && tip.pointer !== null) {
      dispatchTip({ type: 'pointer_none' })
    }
  }

  return (
    <>
      <div
        ref={grid}
        role="grid"
        className={className}
        aria-label={label}
        aria-labelledby={labelledBy}
        aria-readonly="true"
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
        onMouseDown={(event) => event.preventDefault()}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
      >
        {view.rows.map((row, weekday) => (
          // Seven fixed rows, in order: the row is the key.
          <div key={weekday} role="row" className="heat-row">
            {row.map((cell) =>
              cell.focusable ? (
                <div
                  key={keyOf(cell.date)}
                  role="gridcell"
                  className="heat-day"
                  data-date={cell.date}
                  data-level={cell.level}
                  aria-label={cell.name}
                  tabIndex={cell.date === day ? 0 : -1}
                />
              ) : (
                <div key={keyOf(cell.date)} role="gridcell" className="heat-blank" data-date={cell.date} />
              ),
            )}
          </div>
        ))}
      </div>

      {/* Its words repeat the day's name, so screen readers skip it. */}
      <div
        ref={tooltip}
        className="heat-tooltip"
        popover="manual"
        aria-hidden="true"
        onPointerEnter={(event) => canHover(event) && dispatchTip({ type: 'pointer_tooltip' })}
        onPointerLeave={(event) => canHover(event) && dispatchTip({ type: 'pointer_none' })}
      >
        {tipText}
      </div>
    </>
  )
}
