import { type CSSProperties, type FocusEvent, type KeyboardEvent, memo, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronIcon } from '../components/icons.tsx'
import {
  HEAT_TOOLTIP_START,
  type HeatArrow,
  type HeatArrowView,
  type HeatGridDay,
  type HeatMapView,
  type HeatTooltipEvent,
  type HeatYearPick,
  HOVER_SETTLE_MS,
  heatMapArrow,
  heatMapCell,
  heatMapFocusedDay,
  heatMapGridDay,
  heatMapKey,
  heatTooltipDay,
  heatTooltipPlace,
  heatTooltipStep,
  heatTooltipWaiting,
  isHeatMapKey,
} from '../stats/heatMapView.ts'
import { STATS_WORDS } from '../stats/statsPage.ts'
import './StatsHeatMap.css'

const YEAR_TITLE_ID = 'stats-heat-year'

/** Room kept around a day for its focus ring (1.5 + 3 px), in px: the box's padding and each day's scroll margin (StatsHeatMap.css). */
const RING_ROOM = 5

/** Hover tooltips only where there is a real pointer, as the app's other tooltips (global.css). */
function canHover(event: PointerEvent): boolean {
  return event.pointerType !== 'touch' && window.matchMedia('(hover: hover)').matches
}

function hidePopover(element: HTMLElement): void {
  if (element.matches(':popover-open')) {
    element.hidePopover()
  }
}

interface YearArrowProps {
  readonly which: HeatArrow
  readonly arrow: HeatArrowView
  readonly onPress: () => void
}

/**
 * A year arrow (D-123, D-132): 44 px, a 16 px chevron in secondary text, and
 * the app's tooltip. At the end of the range it is greyed but focusable
 * (aria-disabled, not disabled), described by its reason, as greyed chips
 * are (D-96); a press is still reported, and the logic ignores it.
 */
function YearArrow({ which, arrow, onPress }: YearArrowProps) {
  const tooltipId = `stats-heat-${which}-tooltip`
  return (
    <button
      type="button"
      className="heat-arrow has-tooltip"
      data-greyed={arrow.greyed}
      aria-label={arrow.name}
      aria-disabled={arrow.greyed ? true : undefined}
      aria-describedby={arrow.description !== null ? tooltipId : undefined}
      onClick={onPress}
    >
      <ChevronIcon direction={which === 'previous' ? 'left' : 'right'} />
      <span id={tooltipId} className="tooltip" aria-hidden="true">
        {arrow.tooltip}
      </span>
    </button>
  )
}

/** The legend (D-37, D-124): "Less", the five shades, "More", read as one image named for its steps, with no tooltips. */
function HeatLegend({ name }: { readonly name: string }) {
  return (
    <div className="heat-legend" role="img" aria-label={name}>
      <span aria-hidden="true">{STATS_WORDS.less}</span>
      {[0, 1, 2, 3, 4].map((level) => (
        <span key={level} className="heat-legend-square" data-level={level} aria-hidden="true" />
      ))}
      <span aria-hidden="true">{STATS_WORDS.more}</span>
    </div>
  )
}

export interface StatsHeatMapProps {
  readonly view: HeatMapView
  /** A press on an arrow that changes the year: the page keeps the year and reads out the announcement. */
  readonly onYear: (pick: HeatYearPick) => void
}

/**
 * The heat map (spec 5; D-123, D-124, D-126, D-132, D-134, D-136). Display
 * only (D-69): the year's days, names, tooltips and arrows come from
 * heatMapView.ts, and so do the keys, the grid's day and the tooltip's
 * rules; this component draws them, keeps the grid's day and the tooltip's
 * state, and moves focus.
 *
 * The grid is one ARIA grid, seven rows of weekdays with a column per week,
 * drawn as rows. Focus uses a roving tabindex: the grid's day is the one Tab
 * stop, and a key moves real focus to the next day, so the browser's own
 * focus-visible draws the ring and scrolls nothing it shouldn't. A press on
 * a day would focus it, so a mouse press in the grid is stopped: a click
 * changes nothing.
 *
 * The tooltip is one element in the top layer (popover="manual"), placed
 * from the day's rectangle, so the scroll box can't cut it off.
 */
export const StatsHeatMap = memo(function StatsHeatMap({ view, onYear }: StatsHeatMapProps) {
  const [kept, setKept] = useState<HeatGridDay | null>(null)
  const day = heatMapGridDay(kept, view)
  const [tip, setTip] = useState(HEAT_TOOLTIP_START)
  const tipDay = heatTooltipDay(tip, day)
  const tipCell = tipDay === null ? null : heatMapCell(view, tipDay)
  const tipText = tipCell !== null && tipCell.focusable ? tipCell.tooltip : null

  const box = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const tooltip = useRef<HTMLDivElement>(null)

  const dispatchTip = (event: HeatTooltipEvent): void => setTip((state) => heatTooltipStep(state, event))
  const cellElement = (date: string): HTMLElement | null => grid.current?.querySelector<HTMLElement>(`[data-date="${date}"]`) ?? null

  // The box starts scrolled to the last day shown, and again after a year change (D-128). In a later year that is
  // December 31, a blank day: it is found by its date all the same.
  useLayoutEffect(() => {
    const element = box.current
    const cell = grid.current?.querySelector<HTMLElement>(`[data-date="${view.lastShownDay}"]`)
    if (element === null || cell === null || cell === undefined) {
      return
    }
    element.scrollLeft += cell.getBoundingClientRect().right + RING_ROOM - element.getBoundingClientRect().right
  }, [view.year, view.lastShownDay])

  // A hover moves the tooltip only once the pointer settles (heatMapView.ts).
  useEffect(() => {
    if (!heatTooltipWaiting(tip)) {
      return undefined
    }
    const timeout = window.setTimeout(() => setTip((state) => heatTooltipStep(state, { type: 'settle' })), HOVER_SETTLE_MS)
    return () => window.clearTimeout(timeout)
  }, [tip])

  // The tooltip: shown for its day while the day is in the box's view, placed from its rectangle, following any scroll.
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
      const cell = grid.current?.querySelector<HTMLElement>(`[data-date="${tipDay}"]`)
      const frame = box.current
      if (cell === null || cell === undefined || frame === null) {
        hidePopover(element)
        return
      }
      const day = cell.getBoundingClientRect()
      const seen = frame.getBoundingClientRect()
      if (day.left < seen.left || day.right > seen.left + frame.clientWidth) {
        hidePopover(element)
        return
      }
      if (!element.matches(':popover-open')) {
        element.showPopover()
      }
      const size = element.getBoundingClientRect()
      const { left, top } = heatTooltipPlace(day, size, document.documentElement.clientWidth)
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
  }, [tipDay, tipText])

  function onArrow(which: HeatArrow): void {
    const pick = heatMapArrow(view, which)
    if (pick === null) {
      return
    }
    setKept(null)
    setTip(HEAT_TOOLTIP_START)
    onYear(pick)
  }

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
    setKept({ year: view.year, day: next })
    dispatchTip({ type: 'key_move' })
    const cell = cellElement(next)
    cell?.focus({ preventScroll: true })
    cell?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  function onFocus(event: FocusEvent<HTMLDivElement>): void {
    // A day that gets focus becomes the grid's day (a Tab in, a key move), so a date change at midnight leaves it there.
    const date = event.target instanceof HTMLElement ? event.target.dataset.date : undefined
    const focused = date === undefined ? null : heatMapFocusedDay(view, date)
    if (focused !== null) {
      setKept((last) => (last !== null && last.year === focused.year && last.day === focused.day ? last : focused))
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
    <section className="heat-section" aria-labelledby={YEAR_TITLE_ID}>
      <div className="heat-head">
        <div className="heat-years">
          <YearArrow which="previous" arrow={view.previous} onPress={() => onArrow('previous')} />
          <h2 id={YEAR_TITLE_ID} className="stats-section-title heat-year">
            {view.year}
          </h2>
          <YearArrow which="next" arrow={view.next} onPress={() => onArrow('next')} />
        </div>
        <HeatLegend name={view.legendName} />
      </div>

      <div ref={box} className="heat-box">
        <div className="heat-map" data-weekdays={view.weekdayForm} style={{ '--heat-weeks': view.columnCount } as CSSProperties}>
          <div className="heat-months" aria-hidden="true">
            {view.monthLabels.map((label) => (
              <span key={label.text} style={{ gridColumn: label.column + 1 }}>
                {label.text}
              </span>
            ))}
          </div>
          <div className="heat-weekdays" aria-hidden="true">
            {view.weekdayLabels.map((label, row) => (
              // Seven fixed rows, in order: the row is the key.
              <span key={row}>{label}</span>
            ))}
          </div>
          <div
            ref={grid}
            role="grid"
            className="heat-grid"
            aria-label={view.name}
            aria-readonly="true"
            onKeyDown={onKeyDown}
            onFocus={onFocus}
            onBlur={onBlur}
            onMouseDown={(event) => event.preventDefault()}
            onPointerMove={onPointerMove}
            onPointerLeave={onPointerLeave}
          >
            {view.rows.map((row) => (
              <div key={row[0].date} role="row" className="heat-row">
                {row.map((cell) =>
                  cell.focusable ? (
                    <div
                      key={cell.date}
                      role="gridcell"
                      className="heat-day"
                      data-date={cell.date}
                      data-level={cell.level}
                      aria-label={cell.name}
                      tabIndex={cell.date === day ? 0 : -1}
                    />
                  ) : (
                    <div key={cell.date} role="gridcell" className="heat-blank" data-date={cell.date} />
                  ),
                )}
              </div>
            ))}
          </div>
        </div>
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
    </section>
  )
})
