import { describe, expect, it } from 'vitest'
import { POP_OUT_SIZE, POP_OUT_WINDOW_OPTIONS, POP_OUT_WORDS, popOutAllowed, popOutButtonLabel, popOutButtonShown, popOutDots } from './popOut.ts'

// Spec 6.5 and 14, "Pop-out" (D-119, D-120, D-157). What its card shows is in
// PopOut.test.tsx, its size in popOutSizer.test.ts and its keys in
// shortcuts.test.ts.

describe('the size it opens at', () => {
  it('asks for a window 380 by 110 px (S1, D-157)', () => {
    expect(POP_OUT_SIZE).toEqual({ width: 380, height: 110 })
  })

  it('opens at that size every time, in the browser’s place, not at the size the last window closed at (S1, D-122)', () => {
    expect(POP_OUT_WINDOW_OPTIONS).toEqual({ width: 380, height: 110, preferInitialWindowPlacement: true })
  })
})

describe('the pop-out button (D-119)', () => {
  const SUPPORTED = { apiPresent: true, secureContext: true }
  const RUNNING_HERE = { runsTimer: true, outOfDate: false }

  it('shows in the tab running the timer, where the browser can open the window', () => {
    expect(popOutButtonShown(RUNNING_HERE, SUPPORTED)).toBe(true)
  })

  it('is hidden without the API (Safari, phones) or outside a secure context', () => {
    expect(popOutButtonShown(RUNNING_HERE, { apiPresent: false, secureContext: true })).toBe(false)
    expect(popOutButtonShown(RUNNING_HERE, { apiPresent: true, secureContext: false })).toBe(false)
    expect(popOutButtonShown(RUNNING_HERE, { apiPresent: false, secureContext: false })).toBe(false)
  })

  it('is hidden in a tab not running the timer, and in an out-of-date tab, even one still running the timer (D-95)', () => {
    expect(popOutButtonShown({ runsTimer: false, outOfDate: false }, SUPPORTED)).toBe(false)
    expect(popOutButtonShown({ runsTimer: true, outOfDate: true }, SUPPORTED)).toBe(false)
    expect(popOutButtonShown({ runsTimer: false, outOfDate: true }, SUPPORTED)).toBe(false)
  })

  it('an open pop-out may stay open only while this tab runs the timer and isn’t out of date (Use here, D-95)', () => {
    expect(popOutAllowed(RUNNING_HERE)).toBe(true)
    // Use here in another tab: this one no longer runs the timer.
    expect(popOutAllowed({ runsTimer: false, outOfDate: false })).toBe(false)
    expect(popOutAllowed({ runsTimer: true, outOfDate: true })).toBe(false)
  })

  it('reads "Pop out", and "Close the pop-out" while the pop-out is open', () => {
    expect(popOutButtonLabel(false)).toBe('Pop out')
    expect(popOutButtonLabel(true)).toBe('Close the pop-out')
    expect(POP_OUT_WORDS.open).toBe('Pop out')
  })
})

describe('popOutDots: the card’s dots (D-157)', () => {
  it('14 px, and 10 px with more than 5 sessions before the long break, which go first in a narrow window (Z1)', () => {
    const sizes = [2, 3, 4, 5, 6, 7, 8].map((longBreakAfter) => popOutDots({ longBreakAfter }))
    expect(sizes.map(({ size }) => size)).toEqual([14, 14, 14, 14, 10, 10, 10])
    expect(sizes.map(({ many }) => many)).toEqual([false, false, false, false, true, true, true])
  })
})
