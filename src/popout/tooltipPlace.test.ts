import { describe, expect, it } from 'vitest'
import { type Box, placeTooltip, TOOLTIP_EDGE, TOOLTIP_GAP, tooltipPlace } from './tooltipPlace.ts'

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

describe('beside another button (D-194, I3)', () => {
  /** The bottom row at 380 by 110, during a session: Notes, Stop and Pause. */
  const [NOTE, STOP, PAUSE]: readonly Box[] = [
    { left: 204, top: 58, width: 36, height: 36 },
    { left: 242, top: 58, width: 36, height: 36 },
    { left: 284, top: 58, width: 82, height: 36 },
  ]
  const WINDOW = { width: 380, height: 110 }

  it('Stop’s goes above it, off the Notes button at its left; the one of Notes stays at its left, where there is nothing', () => {
    expect(tooltipPlace(STOP, { width: 66, height: 26 }, WINDOW, 'icon', [NOTE, PAUSE])).toEqual({ left: 227, top: 24, side: 'above' })
    expect(tooltipPlace(NOTE, { width: 75, height: 26 }, WINDOW, 'icon', [STOP, PAUSE]).side).toBe('left')
  })

  it('and beside the button above it, in the tall layout after an early stop: as little as it must', () => {
    const undo = { left: 200, top: 190, width: 50, height: 32 }
    const stop = { left: 237, top: 221, width: 36, height: 36 }
    const at = tooltipPlace(stop, { width: 66, height: 26 }, { width: 380, height: 300 }, 'icon', [undo, { left: 130, top: 221, width: 100, height: 36 }])
    expect(at).toEqual({ left: 250, top: 187, side: 'above' })
  })

  it('covers no other button of the row, for each of its symbols, in any window it can have', () => {
    for (let width = 290; width <= 700; width += 5) {
      const shift = width - 380
      const row = [NOTE, STOP, PAUSE].map((box) => ({ ...box, left: box.left + shift }))
      for (const [button, size] of [[row[0], 75], [row[1], 66], [row[1], 103]] as const) {
        const others = row.filter((box) => box !== button)
        const { left, top } = tooltipPlace(button, { width: size, height: 26 }, { width, height: 110 }, 'icon', others)
        for (const other of others) {
          expect(left >= other.left + other.width || left + size <= other.left || top >= other.top + other.height || top + 26 <= other.top, `${size} at ${width}`).toBe(true)
        }
      }
    }
  })

  it('nor the clock above them, whose digits end where the main button does (D-195, T3)', () => {
    for (let width = 290; width <= 700; width += 5) {
      const shift = width - 380
      const clock = { left: 270 + shift, top: 12, width: 96, height: 40 }
      const row = [NOTE, STOP, PAUSE].map((box) => ({ ...box, left: box.left + shift }))
      for (const [button, size] of [[row[0], 75], [row[1], 66], [row[1], 103]] as const) {
        const others = [clock, ...row.filter((box) => box !== button)]
        const { left, top } = tooltipPlace(button, { width: size, height: 26 }, { width, height: 110 }, 'icon', others)
        for (const other of others) {
          expect(left >= other.left + other.width || left + size <= other.left || top >= other.top + other.height || top + 26 <= other.top, `${size} at ${width}`).toBe(true)
        }
        // Still over its own button, or level with it at its left, so the mouse can get onto it.
        expect(left < button.left + button.width && left + size >= button.left - TOOLTIP_GAP, `${size} at ${width}`).toBe(true)
      }
    }
  })

  it('it asks the page for the clock and the buttons that can be pressed, and leaves out its own and those that aren’t shown', () => {
    const rect = (box: Box) => ({ getBoundingClientRect: () => box })
    const tooltip = { style: { left: '', top: '' }, dataset: {} as Record<string, string>, ...rect({ left: 0, top: 0, width: 66, height: 26 }) }
    const stop = { ...rect(STOP), querySelector: (what: string) => (what === '.tooltip' ? tooltip : null) }
    const asked: string[] = []
    const place = (...buttons: readonly object[]): string | undefined => {
      const page = { querySelectorAll: (what: string) => (asked.push(what), buttons) }
      placeTooltip({ innerWidth: 380, innerHeight: 110, document: page } as unknown as Window, stop as unknown as Element)
      return tooltip.dataset.side
    }
    expect(place(stop)).toBe('left')
    expect(place(stop, rect({ left: 0, top: 0, width: 0, height: 0 }))).toBe('left')
    expect(place(stop, rect(NOTE), rect(PAUSE))).toBe('above')
    expect(tooltip.style).toEqual({ left: '227px', top: '24px' })
    expect(new Set(asked)).toEqual(new Set(['.popout-clock, button:not([inert], [inert] *)']))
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
