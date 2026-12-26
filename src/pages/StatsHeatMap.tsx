import { type CSSProperties, memo, useLayoutEffect, useRef, useState } from 'react'
import { ChevronIcon } from '../components/icons.tsx'
import { HEAT_TOOLTIP_START } from '../stats/heatGrid.ts'
import {
  type HeatArrow,
  type HeatArrowView,
  type HeatGridDay,
  type HeatMapView,
  type HeatYearPick,
  heatMapArrow,
  heatMapFocusedDay,
  heatMapGridDay,
} from '../stats/heatMapView.ts'
import { STATS_WORDS } from '../stats/statsPage.ts'
import { heatDayElement } from './heatDayElement.ts'
import { HeatGrid } from './HeatGrid.tsx'
import './StatsHeatMap.css'

const YEAR_TITLE_ID = 'stats-heat-year'

/** Room kept around a day for its focus ring (1.5 + 3 px), in px: the box's padding and each day's scroll margin (StatsHeatMap.css). */
const RING_ROOM = 5

/** Each day has a square of its own. */
const ownSquare = (date: string): string => date

interface YearArrowProps {
  readonly which: HeatArrow
  readonly arrow: HeatArrowView
  readonly onPress: () => void
}

/**
 * A year arrow (D-123, D-132): 44 px, a 16 px chevron in secondary text, and
 * the app's tooltip. At the end of the range it is greyed but focusable
 * (aria-disabled, not disabled), described by its reason
 * (D-96); a press is still reported, and the logic ignores it.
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
 * The old heat map (spec 5; D-123, D-124, D-126, D-132, D-134, D-136), which
 * only a tag's page has now, until slice R8 deletes it. Display only (D-69):
 * the year's days, names, tooltips and arrows come from heatMapView.ts. The
 * grid itself, with its keys and its tooltip, is HeatGrid.tsx, which History
 * uses too; this component draws what is around it, and keeps the grid's day.
 */
export const StatsHeatMap = memo(function StatsHeatMap({ view, onYear }: StatsHeatMapProps) {
  const [kept, setKept] = useState<HeatGridDay | null>(null)
  const day = heatMapGridDay(kept, view)
  const [tip, setTip] = useState(HEAT_TOOLTIP_START)
  const box = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)

  // The box starts scrolled to the last day shown, and again after a year change (D-128). In a later year that is
  // December 31, a blank day: it is found by its date all the same.
  useLayoutEffect(() => {
    const element = box.current
    const cell = heatDayElement(grid.current, view.lastShownDay)
    if (element === null || cell === null) {
      return
    }
    element.scrollLeft += cell.getBoundingClientRect().right + RING_ROOM - element.getBoundingClientRect().right
  }, [view.year, view.lastShownDay])

  function onDay(date: string): void {
    const focused = heatMapFocusedDay(view, date)
    if (focused !== null) {
      setKept((last) => (last !== null && last.year === focused.year && last.day === focused.day ? last : focused))
    }
  }

  function onArrow(which: HeatArrow): void {
    const pick = heatMapArrow(view, which)
    if (pick === null) {
      return
    }
    setKept(null)
    setTip(HEAT_TOOLTIP_START)
    onYear(pick)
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
          <HeatGrid view={view} day={day} onDay={onDay} tip={tip} onTip={setTip} grid={grid} frame={box} className="heat-grid" label={view.name} keyOf={ownSquare} />
        </div>
      </div>
    </section>
  )
})
