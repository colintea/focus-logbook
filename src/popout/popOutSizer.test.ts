import { describe, expect, it } from 'vitest'
import { FakePopOut, type FakeWindowOptions } from '../testing/popOutWindow.ts'
import { RESIZE_SETTLE_MS, SLIDE_MS } from './popOutSizer.ts'

// The pop-out's size (slice R11, S1 to S9; spec 6.5 and 14, D-121, D-189),
// against a window that behaves like Chrome's: a page may resize it once for
// each click or key press, never after Esc, and each resize lands 2 px off.

/** The slide, the resize after it, and the wait after which a new size is a drag. */
const DONE = SLIDE_MS + RESIZE_SETTLE_MS + 200

/** Within the 2 px each resize lands off. */
function expectSize({ size: [width, height] }: FakePopOut, expectedWidth: number, expectedHeight: number, what = ''): void {
  expect(Math.abs(width - expectedWidth), `${what} width ${width}, not ${expectedWidth}`).toBeLessThanOrEqual(2)
  expect(Math.abs(height - expectedHeight), `${what} height ${height}, not ${expectedHeight}`).toBeLessThanOrEqual(2)
}

/** From letting go of the window's edge to a press: sooner than the size is looked at again, but no hand is quicker. */
const TO_A_PRESS_MS = 20

function drag(popOut: FakePopOut, width: number, height: number, steps?: 1 | 3): void {
  popOut.window.drag(width, height, steps)
  popOut.pass(TO_A_PRESS_MS)
}

/** The heights that were asked for, in turn. */
const asked = (popOut: FakePopOut): number[] => popOut.window.asked.map(([, height]) => height)

describe('opening and closing (S2, S3)', () => {
  it.each([
    ['an empty note', 'n', 1, 214],
    ['a note of 3 lines', 'n', 3, 214],
    ['a note of 10 lines', 'n', 10, 361],
    ['a note of 30 lines', 'n', 30, 361],
  ] as const)('%s: it grows at once, and shrinks after the slide', (_what, key, lines, height) => {
    const popOut = new FakePopOut()
    popOut.lines = lines
    popOut.key(key)
    expect(asked(popOut)).toEqual([height])
    popOut.pass(DONE)
    expectSize(popOut, 380, height)
    popOut.key(key)
    popOut.pass(SLIDE_MS)
    expect(asked(popOut)).toEqual([height]) // Not while it still slides.
    popOut.pass(40)
    expect(asked(popOut)).toEqual([height, 110])
    popOut.pass(DONE)
    expectSize(popOut, 380, 110)
  })

  it.each([
    [1, 163],
    [2, 201],
    [3, 239],
    [24, 361],
  ])('%i rows of names: %i px high', (rows, height) => {
    const popOut = new FakePopOut()
    popOut.rows = rows
    popOut.click('preset')
    popOut.pass(DONE)
    expect(asked(popOut)).toEqual([height])
    expectSize(popOut, 380, height)
  })

  it('the paper waits until the window has grown, and nothing waits if the browser says nothing', () => {
    const popOut = new FakePopOut({ landsAfter: 50 })
    popOut.key('n')
    expect(popOut.sizer.getSnapshot().slidesOut).toBe(false)
    popOut.pass(60)
    expect(popOut.sizer.getSnapshot().slidesOut).toBe(true)

    const silent = new FakePopOut({ refuses: 'ignores' })
    silent.key('n')
    silent.pass(RESIZE_SETTLE_MS)
    expect(silent.sizer.getSnapshot()).toMatchObject({ slidesOut: true, scrolls: true })
  })

  it('from the notes to the names it shrinks after the slide, and back it grows at once; one resize each', () => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('e')
    expect(asked(popOut)).toEqual([214])
    popOut.pass(DONE)
    expect(asked(popOut)).toEqual([214, 163])
    popOut.key('n')
    expect(asked(popOut)).toEqual([214, 163, 214])
    popOut.pass(DONE)
    popOut.key('n')
    popOut.pass(DONE)
    expect(asked(popOut)).toEqual([214, 163, 214, 110])
    expect(popOut.window.refused).toBe(0)
  })

  it('S9: with reduced motion it shrinks in the same press, without waiting', () => {
    const popOut = new FakePopOut({}, () => 0)
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('e')
    expect(asked(popOut)).toEqual([214, 163])
    popOut.pass(DONE)
    popOut.key('e')
    expect(asked(popOut)).toEqual([214, 163, 110])
  })
})

describe('from its own size, never from the one it has (S4)', () => {
  it.each([0, 1, 2, -2])('ten rounds, each resize landing %i px off: the same two sizes every time', (landsOff) => {
    const popOut = new FakePopOut({ landsOff })
    for (let round = 1; round <= 10; round += 1) {
      popOut.key('n')
      popOut.pass(DONE)
      popOut.key('n')
      popOut.pass(DONE)
      expect(asked(popOut).slice(-2)).toEqual([214, 110])
      expectSize(popOut, 380, 110, `round ${round}`)
    }
  })

  it('a window that was already dragged keeps its width, and grows from there', () => {
    const popOut = new FakePopOut()
    drag(popOut, 420, 130)
    popOut.key('n')
    expect(popOut.window.asked).toEqual([[420, 234]])
    popOut.pass(DONE)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 420, 130)
  })

  it('under 110 px high it grows by what its second row needs too, and goes back to its own size', () => {
    const popOut = new FakePopOut()
    drag(popOut, 380, 80)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 380, 214)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 380, 80)
  })

  it('one that is already high enough isn’t resized at all, and only gets what is missing', () => {
    const popOut = new FakePopOut()
    drag(popOut, 380, 300)
    popOut.key('n')
    popOut.pass(DONE)
    expect(asked(popOut)).toEqual([])
    popOut.key('n')
    popOut.pass(DONE)
    expect(asked(popOut)).toEqual([])
    popOut.lines = 30
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('n')
    popOut.pass(DONE)
    expect(asked(popOut)).toEqual([361, 300])
  })

  it('a browser that lets it grow only so far: closing still takes it back to its own size', () => {
    const popOut = new FakePopOut({ maxHeight: 300 })
    popOut.lines = 30
    popOut.key('n')
    popOut.pass(DONE)
    expect(popOut.size[1]).toBe(300)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 380, 110)
  })
})

describe('when the browser refuses to shrink it (S5)', () => {
  /** N, then Esc with the cursor in the note, then Esc again: closed, and the window as high as before. */
  function closedByEsc(options: FakeWindowOptions = {}): FakePopOut {
    const popOut = new FakePopOut(options)
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('Escape', 'field')
    popOut.key('Escape')
    popOut.pass(DONE)
    expectSize(popOut, 380, 214)
    expect(popOut.window.refused).toBe(1)
    return popOut
  }

  it('until then the small layout stays, and the next click or key shrinks it', () => {
    for (const next of [(p: FakePopOut) => p.click(), (p: FakePopOut) => p.key('x'), (p: FakePopOut) => p.key('x', 'field')]) {
      const popOut = closedByEsc()
      expect(popOut.sizer.getSnapshot().atRest).toBe(false)
      next(popOut)
      expect(asked(popOut)).toEqual([214, 110])
      popOut.pass(DONE)
      expectSize(popOut, 380, 110)
      expect(popOut.sizer.getSnapshot().atRest).toBe(true)
    }
  })

  it('Esc again, or once more, changes nothing', () => {
    const popOut = closedByEsc()
    popOut.key('Escape')
    popOut.key('Escape')
    popOut.pass(DONE)
    expectSize(popOut, 380, 214)
    popOut.click()
    popOut.pass(DONE)
    expectSize(popOut, 380, 110)
  })

  it('a press that opens something asks for that resize alone (the trap: the shrink used up the press)', () => {
    const popOut = closedByEsc()
    popOut.lines = 10
    popOut.key('n')
    expect(asked(popOut)).toEqual([214, 361])
    popOut.pass(DONE)
    expectSize(popOut, 380, 361)
    expect(popOut.window.refused).toBe(1)

    // The names are lower than the window is still: they slide out, and then it shrinks to them.
    const names = closedByEsc()
    names.key('e')
    names.pass(DONE)
    expect(asked(names)).toEqual([214, 163])
    expectSize(names, 380, 163)

    // The same note again: the window has the size for it.
    const same = closedByEsc()
    same.click('notes')
    same.pass(DONE)
    expect(asked(same)).toEqual([214])
    expectSize(same, 380, 214)
  })

  it.each([' ', 'Enter'] as const)('%j on a button waits for its click, which may open something', (key) => {
    const popOut = closedByEsc()
    popOut.lines = 10
    popOut.key(key, 'button')
    popOut.pass(80)
    expect(asked(popOut)).toEqual([214])
    popOut.clickOnly('notes')
    expect(asked(popOut)).toEqual([214, 361])

    const other = closedByEsc()
    other.key(key, 'button')
    other.clickOnly('nothing')
    expect(asked(other)).toEqual([214, 110])
  })

  it('Esc right after N closes them, and it shrinks at the next click', () => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(50)
    popOut.key('Escape')
    popOut.pass(DONE)
    expectSize(popOut, 380, 214)
    popOut.click()
    popOut.pass(DONE)
    expectSize(popOut, 380, 110)
  })

  it('a click in the note shortly before Esc still counts, so it shrinks right away', () => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(DONE)
    popOut.click()
    popOut.pass(2000)
    popOut.key('Escape')
    popOut.pass(DONE)
    expectSize(popOut, 380, 110)
  })

  it('a browser that neither shrinks it nor says no is asked again too', () => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(DONE)
    const { resizeTo } = popOut.window
    Object.assign(popOut.window, { resizeTo: () => undefined })
    popOut.key('n')
    popOut.pass(DONE)
    expect(popOut.sizer.getSnapshot().atRest).toBe(false)
    Object.assign(popOut.window, { resizeTo })
    popOut.click()
    popOut.pass(DONE)
    expectSize(popOut, 380, 110)
    expect(popOut.sizer.getSnapshot().atRest).toBe(true)
  })
})

describe('dragged (S6)', () => {
  it('while something is open: closing gives back what opening added', () => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(DONE)
    drag(popOut, 450, 300)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 450, 196)
    // That is its own size from then on.
    popOut.key('e')
    popOut.pass(DONE)
    popOut.key('e')
    popOut.pass(DONE)
    expectSize(popOut, 450, 196)
  })

  it('smaller while something is open: closing never makes it lower than 110 px', () => {
    const popOut = new FakePopOut()
    popOut.lines = 10
    popOut.key('n')
    popOut.pass(DONE)
    drag(popOut, 380, 200)
    popOut.key('n')
    popOut.pass(DONE)
    expect(asked(popOut)).toEqual([361, 110])
    expectSize(popOut, 380, 110)
  })

  it('smaller and larger again in one drag: only where it ends counts', () => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(DONE)
    popOut.window.drag(380, 150)
    drag(popOut, 380, 214)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 380, 110)
  })

  it('while it still has to shrink: that is its own size now, and it isn’t asked to shrink any more', () => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('Escape')
    popOut.pass(DONE)
    drag(popOut, 380, 300)
    expect(popOut.isTall).toBe(true)
    popOut.click()
    popOut.pass(DONE)
    expect(asked(popOut)).toEqual([214])
    expectSize(popOut, 380, 300)
  })

  it('right after a resize it is a drag too, once the window has been where it was asked to be', () => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(100)
    drag(popOut, 380, 260)
    popOut.pass(DONE)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 380, 156)
  })

  it('nor is the first of two that lands after the second was asked for', () => {
    const popOut = new FakePopOut({ landsAfter: 60 })
    popOut.lines = 30
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('e')
    popOut.pass(SLIDE_MS + 40) // It is shrinking to the names now.
    popOut.key('n')
    popOut.pass(DONE)
    expect(asked(popOut)).toEqual([361, 163, 361])
    expectSize(popOut, 380, 361)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 380, 110)
  })

  it('nor is one that lands after a later one was refused: E and Esc at once, with reduced motion', () => {
    const popOut = new FakePopOut({ landsAfter: 60 }, () => 0)
    popOut.lines = 10
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('e')
    popOut.key('Escape')
    popOut.pass(DONE)
    expect(popOut.window.refused).toBe(1)
    expect(popOut.sizer.getSnapshot().atRest).toBe(false)
    popOut.click()
    popOut.pass(DONE)
    expectSize(popOut, 380, 110)
  })

  it('a resize the browser applies late is no drag', () => {
    const popOut = new FakePopOut({ landsAfter: 700 })
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 380, 110)
    popOut.key('n')
    popOut.pass(DONE)
    expect(asked(popOut)).toEqual([214, 110, 214])
  })
})

// At a drag's last resize event Chrome still gives the outer size from the step
// before. The new one follows a moment later, with no event (review of PR #47).
describe.each([1, 3] as const)('the outer size comes after the last event of a drag, in %i step(s) (S6)', (steps) => {
  it('(1) with nothing open: it opens and closes at the size it was dragged to', () => {
    const popOut = new FakePopOut()
    drag(popOut, 520, 140, steps)
    popOut.pass(DONE)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 520, 244, 'open')
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 520, 140, 'closed')
    expect(popOut.window.asked).toEqual([[520, 244], [520, 140]])
  })

  it('(2) with the notes open: closing keeps the new width, and gives back only what opening added', () => {
    const popOut = new FakePopOut({ landsOff: 0 })
    popOut.key('n')
    popOut.pass(DONE)
    drag(popOut, 440, 274, steps)
    popOut.pass(DONE)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 440, 170)
    expect(popOut.window.asked).toEqual([[380, 214], [440, 170]])
  })

  it('(3) 0.2 seconds after the window has shrunk, or has grown: that is a drag too', () => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('n')
    popOut.pass(SLIDE_MS + 50)
    expectSize(popOut, 380, 110)
    popOut.pass(200)
    drag(popOut, 520, 140, steps)
    popOut.pass(DONE)
    popOut.key('n')
    popOut.pass(200)
    expectSize(popOut, 520, 244, 'open')
    drag(popOut, 600, 300, steps)
    popOut.pass(DONE)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 600, 196, 'closed')
  })

  it.each([5, 20, 50, 99])('(4) a press %i ms after it, before the size is looked at again', (after) => {
    const popOut = new FakePopOut()
    popOut.window.drag(520, 140, steps)
    popOut.pass(after)
    popOut.key('n')
    expect(popOut.window.asked).toEqual([[520, 244]])
    popOut.pass(DONE)
    popOut.window.drag(580, 304, steps)
    popOut.pass(after)
    popOut.key('n')
    popOut.pass(DONE)
    expectSize(popOut, 580, 200)
  })

  it.each([20, DONE])('(5) while it still has to shrink after Esc: that is its own size, %i ms later too', (after) => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('Escape')
    popOut.pass(DONE)
    expectSize(popOut, 380, 214)
    popOut.window.drag(520, 140, steps)
    popOut.pass(after)
    popOut.click()
    popOut.pass(DONE)
    expect(asked(popOut)).toEqual([214]) // Nothing is left to shrink.
    expectSize(popOut, 520, 140)
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('n')
    popOut.pass(DONE)
    expect(popOut.window.asked.slice(1)).toEqual([[520, 244], [520, 140]])
  })

  it('right before the window shrinks by itself: after the slide, or at the first press after Esc', () => {
    const slid = new FakePopOut()
    slid.key('n')
    slid.pass(450)
    slid.key('n')
    slid.pass(SLIDE_MS)
    drag(slid, 520, 140, steps) // The slide is over 9 ms after this.
    slid.pass(DONE)
    expect(asked(slid)).toEqual([214])
    expectSize(slid, 520, 140)

    const late = new FakePopOut()
    late.key('n')
    late.pass(50)
    late.key('Escape')
    late.pass(SLIDE_MS + 100)
    expect(late.window.refused).toBe(1)
    drag(late, 520, 140, steps)
    late.click()
    late.pass(DONE)
    expect(asked(late)).toEqual([214])
    expectSize(late, 520, 140)
  })
})

describe('what is no drag, though the size is looked at again (S4, S6)', () => {
  it.each([0, 1, 2, -2])('a resize of its own that landed %i px off, however soon or late the next press comes', (landsOff) => {
    for (const between of [120, 700, DONE]) {
      const popOut = new FakePopOut({ landsOff })
      for (let round = 1; round <= 10; round += 1) {
        popOut.key('n')
        popOut.pass(SLIDE_MS + between)
        popOut.key('n')
        popOut.pass(SLIDE_MS + between)
      }
      popOut.pass(DONE)
      expect(new Set(asked(popOut)), `${between} ms`).toEqual(new Set([214, 110]))
      expectSize(popOut, 380, 110)
    }
  })

  it('a move, which leaves the outer size a pixel up or down where the screen isn’t at 100 %', () => {
    const popOut = new FakePopOut()
    for (let round = 1; round <= 10; round += 1) {
      popOut.key('n')
      popOut.pass(DONE)
      popOut.window.move()
      popOut.pass(DONE)
      popOut.key('n')
      popOut.pass(DONE)
      popOut.window.move()
      popOut.pass(DONE)
    }
    expect(new Set(asked(popOut))).toEqual(new Set([214, 110]))
    expectSize(popOut, 380, 110)
  })
})

describe('only a press on something that opens or closes (S7)', () => {
  it('typing never resizes it, however long the note gets', () => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(DONE)
    for (let letter = 0; letter < 50; letter += 1) {
      popOut.lines = letter
      popOut.key('x', 'field')
      popOut.pass(30)
    }
    expect(asked(popOut)).toEqual([214])
    // It has its full height the next time it is opened.
    popOut.lines = 10
    popOut.click('notes')
    popOut.pass(DONE)
    popOut.click('notes')
    popOut.pass(DONE)
    expect(asked(popOut)).toEqual([214, 110, 361])
  })

  it('names that a start in the main window closes: it tries to shrink, and if that is refused, at the next press here', () => {
    const popOut = new FakePopOut()
    popOut.key('e')
    popOut.pass(DONE)
    popOut.show(null) // No press in this window.
    popOut.pass(DONE)
    expect(popOut.window.refused).toBe(1)
    expectSize(popOut, 380, 163)
    popOut.click()
    popOut.pass(DONE)
    expectSize(popOut, 380, 110)

    // Chrome counts the press in the main window for this one.
    const allowed = new FakePopOut()
    allowed.key('e')
    allowed.pass(DONE)
    allowed.window.press()
    allowed.show(null)
    allowed.pass(DONE)
    expectSize(allowed, 380, 110)
  })
})

describe('closed and opened again within the slide (S8)', () => {
  it.each([2, 3, 4, 5, 6, 7])('N %i times in a row: it ends where the last press says', (times) => {
    for (const between of [10, 60, 200, 390]) {
      const popOut = new FakePopOut()
      for (let press = 0; press < times; press += 1) {
        popOut.key('n')
        popOut.pass(between)
      }
      popOut.pass(DONE)
      expectSize(popOut, 380, times % 2 === 0 ? 110 : 214, `${times} presses, ${between} ms apart`)
      expect(popOut.sizer.getSnapshot()).toMatchObject({ atRest: times % 2 === 0, slidesOut: times % 2 === 1 })
    }
  })
})

describe('the layout (L1)', () => {
  it('a tall window: never the tall layout from the press that opens until it is back at its own size', () => {
    const popOut = new FakePopOut()
    drag(popOut, 380, 262)
    popOut.lines = 10
    expect(popOut.isTall).toBe(true)
    popOut.frames.length = 0
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('e')
    popOut.pass(DONE)
    popOut.key('e')
    popOut.pass(DONE)
    expect(popOut.isTall).toBe(true)
    const tall = popOut.frames.filter((frame) => frame.tall)
    expect(tall.length).toBeGreaterThan(0)
    expect(tall.every(({ height, out }) => out === null && height <= 264)).toBe(true)
  })

  it('a small one never shows it, though it is higher than that while the notes are open, and while it still has to shrink', () => {
    const popOut = new FakePopOut()
    popOut.lines = 10
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('Escape')
    popOut.pass(DONE)
    expect(popOut.size[1]).toBeGreaterThan(300)
    popOut.click()
    popOut.pass(DONE)
    expect(popOut.frames.some(({ tall }) => tall)).toBe(false)
  })

  it('while something is open the card keeps to the height the window had, so its clock and its buttons stay (Z2)', () => {
    const popOut = new FakePopOut()
    drag(popOut, 600, 130)
    popOut.key('n')
    popOut.pass(DONE)
    expect(popOut.sizer.getSnapshot()).toMatchObject({ ownHeight: 130, cardHeight: 130 })
    drag(popOut, 600, 400)
    expect(popOut.sizer.getSnapshot()).toMatchObject({ ownHeight: 130, cardHeight: 130 })
    // A tall one has the small layout then, as high as it is by itself.
    const tall = new FakePopOut()
    drag(tall, 600, 300)
    tall.key('n')
    expect(tall.sizer.getSnapshot()).toMatchObject({ ownHeight: 300, cardHeight: 0 })
  })
})

describe('a browser that refuses every resize (L4)', () => {
  it.each(['throws', 'missing', 'ignores'] as const)('%s: it stays as it is and scrolls while something is open', (refuses) => {
    const popOut = new FakePopOut({ refuses })
    for (const key of ['n', 'e', 'e', 'n', 'n'] as const) {
      popOut.key(key)
      popOut.pass(DONE)
      expect(popOut.size).toEqual([380, 110])
      expect(popOut.sizer.getSnapshot()).toMatchObject({ scrolls: popOut.out !== null, slidesOut: popOut.out !== null, atRest: popOut.out === null })
    }
  })

  it('it scrolls too when it is dragged so low that nothing is left under the card, and not with room enough', () => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(DONE)
    expect(popOut.sizer.getSnapshot().scrolls).toBe(false)
    drag(popOut, 380, 140)
    expect(popOut.sizer.getSnapshot().scrolls).toBe(true)
    drag(popOut, 380, 180)
    expect(popOut.sizer.getSnapshot().scrolls).toBe(false)
  })
})

describe('any order of presses (S1 to S9)', () => {
  /** Always the same runs, whatever the machine. */
  function random(seed: number): () => number {
    let state = seed
    return () => {
      state = (state * 48_271) % 2_147_483_647
      return state / 2_147_483_647
    }
  }

  it('1,000 runs of opening, closing, switching, Esc, presses and drags: one press later it has its own size', () => {
    let drags = 0
    let refusals = 0
    for (let run = 1; run <= 1000; run += 1) {
      const next = random(run)
      const pick = <T>(options: readonly T[]): T => options[Math.floor(next() * options.length)]
      const popOut = new FakePopOut({ landsOff: pick([0, 1, 2, -1]), landsAfter: pick([null, 0, 16, 60]) }, pick([() => 400, () => 0]))
      // Its own size, worked out here from what was done alone.
      let own: [number, number] = [380, 110]
      // What opening added to it, and whether a drag has come since: from then on the window no longer shows it.
      let added = 0
      let isDragged = false
      const log: string[] = []
      for (let action = 0; action < 12; action += 1) {
        const what = pick(['n', 'e', 'n', 'e', 'Escape', 'click', 'letter', 'drag'] as const)
        const wait = pick([5, 100, 380, 450, 1700, 6000])
        log.push(`${what} ${wait}`)
        if (what === 'drag') {
          // A hand takes a moment to get there.
          popOut.pass(DONE)
          const [width, height] = [240 + Math.floor(next() * 500), 52 + Math.floor(next() * 400)]
          if (!isDragged) {
            added = popOut.window.innerHeight - own[1]
          }
          popOut.window.drag(width, height, pick([1, 3]))
          own = [width, popOut.out === null ? height : Math.max(110, height - added)]
          isDragged = popOut.out !== null
          drags += 1
          log.push(`to ${width} x ${height}, own ${own.join(' x ')}`)
        } else if (what === 'click') {
          popOut.click()
        } else if (what === 'letter') {
          popOut.key('x', popOut.out === 'notes' ? 'field' : 'page')
        } else {
          if (popOut.out === null) {
            popOut.lines = pick([1, 3, 10, 30])
            popOut.rows = pick([1, 3, 24])
          }
          const { out } = popOut
          popOut.key(what)
          isDragged &&= popOut.out === out
        }
        popOut.pass(wait)
      }
      if (popOut.out !== null) {
        popOut.key(popOut.out === 'notes' ? 'n' : 'e')
      }
      popOut.pass(DONE)
      popOut.click()
      popOut.pass(DONE)
      refusals += popOut.window.refused
      // What a drag left it with is known to the pixel; what a resize did, to the 2 px it lands off, twice.
      expect(Math.abs(popOut.size[0] - own[0]), `run ${run}: ${popOut.size.join(' x ')}, not ${own.join(' x ')}: ${log.join(', ')}`).toBeLessThanOrEqual(4)
      // From a drag lower than a page can make it, it comes back as low as that.
      const height = Math.abs(popOut.size[1] - own[1]) <= 4 ? own[1] : Math.max(own[1], popOut.window.leastHeight)
      expect(Math.abs(popOut.size[1] - height), `run ${run}: ${popOut.size.join(' x ')}, not ${own.join(' x ')}: ${log.join(', ')}`).toBeLessThanOrEqual(4)
      expect(popOut.sizer.getSnapshot().atRest).toBe(true)
      expect(popOut.window.asked.every(([, height]) => height >= 52), log.join(', ')).toBe(true)
    }
    expect(drags).toBeGreaterThan(500)
    expect(refusals).toBeGreaterThan(300)
  })
})

describe('dragged lower than a page can make it (S4)', () => {
  it('it comes back as low as the browser lets it, at once at rest there, and every time the same', () => {
    const popOut = new FakePopOut({ landsOff: 0 })
    drag(popOut, 300, 52)
    for (let times = 0; times < 3; times += 1) {
      popOut.key('n')
      popOut.pass(DONE)
      popOut.key('n')
      popOut.pass(500)
      expect(popOut.size[1]).toBe(68)
      // Not a second later, once it is clear that no more is to come.
      expect(popOut.sizer.getSnapshot().atRest).toBe(true)
      popOut.pass(DONE)
    }
  })
})

describe('the window closes', () => {
  it('nothing is listened to any more, and nothing is asked of it', () => {
    const popOut = new FakePopOut()
    const before = 1 // The stand-in's own.
    popOut.key('n')
    popOut.pass(DONE)
    popOut.key('n')
    popOut.close()
    popOut.pass(DONE)
    expect(popOut.window.listening()).toBe(before)
    expect(asked(popOut)).toEqual([214])
  })

  it('right after a drag: it isn’t looked at again', () => {
    const popOut = new FakePopOut()
    popOut.key('n')
    popOut.pass(DONE)
    drag(popOut, 520, 300)
    popOut.close()
    expect(popOut.window.waiting()).toBe(0)
  })
})

