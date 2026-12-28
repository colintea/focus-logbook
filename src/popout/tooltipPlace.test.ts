import { describe, expect, it } from 'vitest'
import { TOOLTIP_EDGE, TOOLTIP_GAP, tooltipPlace } from './tooltipPlace.ts'

// Where the pop-out's tooltips go (spec 6.3, 6.5; D-189, T1). That they are as
// large as this says, and that nothing scrolls for them, is checked in a real
// browser.

const NOTES = { width: 76, height: 28 }
/** The Notes button at 380 by 110, left of "Start focus". */
const ICON = { left: 218, top: 58, width: 36, height: 36 }

describe('the icon’s tooltip (T1)', () => {
  it('is at its left, level with it, and doesn’t cover the clock above it', () => {
    expect(tooltipPlace(ICON, NOTES, { width: 380, height: 110 }, 'icon')).toEqual({ left: 134, top: 62, side: 'left' })
  })

  it('under 340 px wide it is above it, and at 340 not', () => {
    expect(tooltipPlace({ ...ICON, left: 177 }, NOTES, { width: 339, height: 110 }, 'icon')).toEqual({ left: 157, top: 22, side: 'above' })
    expect(tooltipPlace({ ...ICON, left: 178 }, NOTES, { width: 340, height: 110 }, 'icon').side).toBe('left')
  })

  it('also where the left has no room for it, in the tall layout of a narrow window', () => {
    expect(tooltipPlace({ left: 76, top: 180, width: 36, height: 36 }, NOTES, { width: 340, height: 245 }, 'icon')).toEqual({ left: 56, top: 144, side: 'above' })
  })
})

describe('the tooltip of a name that is cut short (T1)', () => {
  const name = { width: 170, height: 28 }

  it('goes below it where that fits, and above it at the bottom of the window', () => {
    const first = { left: 4, top: 118, width: 170, height: 36 }
    expect(tooltipPlace(first, name, { width: 380, height: 201 }, 'name')).toEqual({ left: 4, top: 162, side: 'below' })
    expect(tooltipPlace(first, name, { width: 380, height: 163 }, 'name')).toEqual({ left: 4, top: 82, side: 'above' })
  })

  it('moves left as far as it must at the right side', () => {
    expect(tooltipPlace({ left: 250, top: 118, width: 120, height: 36 }, name, { width: 380, height: 163 }, 'name').left).toBe(206)
  })
})

describe('every tooltip', () => {
  it('is whole inside the window, wherever its button is, and never on its own button while there is room (T1)', () => {
    for (const kind of ['icon', 'name'] as const) {
      for (const width of [240, 280, 300, 340, 380, 600, 1000]) {
        for (const height of [110, 163, 214, 245, 361, 600]) {
          for (let left = 0; left <= width - 36; left += 18) {
            for (let top = 0; top <= height - 36; top += 18) {
              const button = { left, top, width: 36, height: 36 }
              const tooltip = { width: Math.min(232, 76 + (left % 160)), height: top % 36 === 0 ? 28 : 47 }
              const at = tooltipPlace(button, tooltip, { width, height }, kind)
              const where = `${kind} ${width}x${height} at ${left},${top}`
              expect(at.left, where).toBeGreaterThanOrEqual(TOOLTIP_EDGE)
              expect(at.top, where).toBeGreaterThanOrEqual(TOOLTIP_EDGE)
              expect(at.left + tooltip.width, where).toBeLessThanOrEqual(width - TOOLTIP_EDGE)
              expect(at.top + tooltip.height, where).toBeLessThanOrEqual(height - TOOLTIP_EDGE)
              if (at.side === 'above' && top - TOOLTIP_GAP - tooltip.height >= TOOLTIP_EDGE) {
                expect(at.top + tooltip.height, where).toBe(top - TOOLTIP_GAP)
              }
            }
          }
        }
      }
    }
  })
})
