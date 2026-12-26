import { describe, expect, it } from 'vitest'
import {
  HEAT_TOOLTIP_START,
  type HeatTooltipEvent,
  type HeatTooltipState,
  heatTooltipDay,
  heatTooltipPlace,
  heatTooltipStep,
  heatTooltipWaiting,
} from './heatGrid.ts'

// The tooltip of a grid of days, History's and the old year's on a tag's page.
// The spoken names and the keys are tested over each of the two, in
// history.test.ts and, until slice R8, heatMapView.test.ts.

describe('the tooltip (D-126, D-134 notes)', () => {
  const run = (events: readonly HeatTooltipEvent[], start: HeatTooltipState = HEAT_TOOLTIP_START): HeatTooltipState => events.reduce(heatTooltipStep, start)
  const GRID_DAY = '2026-12-19'

  it('hidden until a hover or keyboard focus', () => {
    expect(heatTooltipDay(HEAT_TOOLTIP_START, GRID_DAY)).toBeNull()
    expect(heatTooltipDay(run([{ type: 'focus', keyboard: false }]), GRID_DAY)).toBeNull()
    expect(heatTooltipDay(run([{ type: 'focus', keyboard: true }]), GRID_DAY)).toBe(GRID_DAY)
  })

  it('the first hover shows at once; another day waits for the pointer to settle', () => {
    const first = run([{ type: 'pointer_day', date: '2026-06-01' }])
    expect(heatTooltipDay(first, GRID_DAY)).toBe('2026-06-01')
    expect(heatTooltipWaiting(first)).toBe(false)
    const moving = heatTooltipStep(first, { type: 'pointer_day', date: '2026-06-02' })
    expect(heatTooltipDay(moving, GRID_DAY)).toBe('2026-06-01')
    expect(heatTooltipWaiting(moving)).toBe(true)
    expect(heatTooltipDay(heatTooltipStep(moving, { type: 'settle' }), GRID_DAY)).toBe('2026-06-02')
  })

  it('the pointer can move onto the tooltip, across another day, without it moving or closing', () => {
    const onTooltip = run([{ type: 'pointer_day', date: '2026-06-02' }, { type: 'pointer_day', date: '2026-06-01' }, { type: 'pointer_none' }, { type: 'pointer_tooltip' }, { type: 'settle' }])
    expect(heatTooltipDay(onTooltip, GRID_DAY)).toBe('2026-06-02')
  })

  it('when the pointer leaves: back to the grid’s day with keyboard focus, else hidden', () => {
    const hovered = [{ type: 'pointer_day', date: '2026-06-01' }, { type: 'pointer_none' }, { type: 'settle' }] as const
    expect(heatTooltipDay(run(hovered), GRID_DAY)).toBeNull()
    expect(heatTooltipDay(run([{ type: 'focus', keyboard: true }, ...hovered]), GRID_DAY)).toBe(GRID_DAY)
  })

  it('one at a time: the day last hovered or moved to', () => {
    const hoveredThenMoved = run([{ type: 'focus', keyboard: true }, { type: 'pointer_day', date: '2026-06-01' }, { type: 'key_move' }])
    expect(heatTooltipDay(hoveredThenMoved, '2026-06-08')).toBe('2026-06-08')
    expect(heatTooltipDay(run([{ type: 'pointer_day', date: '2026-06-03' }, { type: 'settle' }], hoveredThenMoved), '2026-06-08')).toBe('2026-06-03')
  })

  it('Esc hides it until the next key move or hover', () => {
    const escaped = run([{ type: 'focus', keyboard: true }, { type: 'escape' }])
    expect(heatTooltipDay(escaped, GRID_DAY)).toBeNull()
    expect(heatTooltipDay(heatTooltipStep(escaped, { type: 'key_move' }), GRID_DAY)).toBe(GRID_DAY)
    expect(heatTooltipDay(heatTooltipStep(escaped, { type: 'pointer_day', date: '2026-06-01' }), GRID_DAY)).toBe('2026-06-01')
  })

  it('leaving the grid with the keyboard hides it', () => {
    expect(heatTooltipDay(run([{ type: 'focus', keyboard: true }, { type: 'blur' }]), GRID_DAY)).toBeNull()
  })

  describe('its place, from the day’s rectangle', () => {
    const size = { width: 120, height: 28 }
    const day = (left: number, top: number) => ({ left, top, right: left + 12, bottom: top + 12 })

    it('above the day, 8 px from it, its right edge on the day’s right edge', () => {
      expect(heatTooltipPlace(day(600, 400), size, 1280)).toEqual({ left: 492, top: 364 })
    })

    it('below the day where there isn’t room above', () => {
      expect(heatTooltipPlace(day(600, 20), size, 1280)).toEqual({ left: 492, top: 40 })
    })

    it('never closer than 16 px to either side of the window', () => {
      expect(heatTooltipPlace(day(40, 400), size, 320).left).toBe(16)
      expect(heatTooltipPlace(day(310, 400), size, 320).left).toBe(320 - 16 - 120)
    })
  })
})
