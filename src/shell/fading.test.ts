import { describe, expect, it } from 'vitest'
import { FADES_AFTER_MS, fadesIn, type Fading, onlyBringsBack } from './fading.ts'

// Slice R10's checks F1 to F5 (spec 6.11, D-188) over a clock of our own. That
// each of these really reaches the rule, and what the fade looks like, is
// checked in a browser.

const AT = 50_000
const running: Fading = { distractionFree: true, running: true, moreContrast: false, lastSign: AT }
const faded = (fading: Fading, after: number): boolean => fadesIn(fading, AT + after) === 0

describe('when the buttons fade (F1, F2, F4)', () => {
  it('3 seconds after the last sign of you: there at 2.9, gone at 3.1', () => {
    expect(FADES_AFTER_MS).toBe(3000)
    expect([faded(running, 0), faded(running, 2900), faded(running, 3000), faded(running, 3100)]).toEqual([false, false, true, true])
    expect(fadesIn(running, AT + 2900)).toBe(100)
  })

  it.each(['going in', 'a start or resume', 'a mouse movement', 'a press or a tap'])('%s starts the 3 seconds again, also once they have faded', () => {
    for (const later of [2900, 3100, 60_000]) {
      const again = { ...running, lastSign: AT + later }
      expect([faded(again, later), faded(again, later + 2900), faded(again, later + 3100)]).toEqual([false, false, true])
    }
  })

  it('whatever stops the clock brings them back, and they stay for as long as it doesn’t run', () => {
    expect(faded(running, 10_000)).toBe(true)
    expect(fadesIn({ ...running, running: false }, AT + 10_000)).toBeNull()
  })

  it('never with more contrast, nor outside distraction-free', () => {
    expect(fadesIn({ ...running, moreContrast: true }, AT + 10_000)).toBeNull()
    expect(fadesIn({ ...running, distractionFree: false }, AT + 10_000)).toBeNull()
  })
})

describe('a press on them (F3, F5)', () => {
  const press = { pointerType: 'touch', faded: true, showsFocus: false }

  it('a finger on faded ones only brings them back', () => {
    expect(onlyBringsBack(press)).toBe(true)
    expect(onlyBringsBack({ ...press, pointerType: 'pen' })).toBe(true)
  })

  it('it presses once they are back, and a group that stayed for its focus ring always does', () => {
    expect(onlyBringsBack({ ...press, faded: false })).toBe(false)
    expect(onlyBringsBack({ ...press, showsFocus: true })).toBe(false)
  })

  it('a mouse always presses: moving there brought them back', () => {
    expect(onlyBringsBack({ ...press, pointerType: 'mouse' })).toBe(false)
  })
})
