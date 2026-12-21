import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyStylesheets, followTheme, measuredWithoutScrollbar, popOutResizer, RESIZE_SETTLE_MS, type ResizableWindow, type ThemedDocument } from './popOutWindow.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

// Spec 6.5 and 14, "Pop-out" (D-117, D-120): the pop-out follows the main
// tab's theme as it changes, and its page links the app's stylesheets,
// never copying them as style text (the build has no <style> elements; the
// dev server's are copied there only). These tests run in Node without a
// DOM (D-69), on stand-in documents; the real window is checked in a browser.

/** A document's `<html>` with a data-theme, or none. */
function themed(theme?: string): ThemedDocument {
  const dataset: DOMStringMap = {}
  if (theme !== undefined) {
    dataset.theme = theme
  }
  return { documentElement: { dataset } }
}

/** A watch the test fires by hand, as the MutationObserver would. */
function manualWatch() {
  let listener: (() => void) | null = null
  let stopped = 0
  return {
    watch: (onChange: () => void) => {
      listener = onChange
      return () => {
        stopped += 1
        listener = null
      }
    },
    fire: () => listener?.(),
    stopped: () => stopped,
  }
}

describe('followTheme (D-117)', () => {
  it('copies the theme at once, and again at each change of the main page’s theme', () => {
    const main = themed('light')
    const popOut = themed()
    const watch = manualWatch()
    followTheme(main, popOut, watch.watch)
    expect(popOut.documentElement.dataset.theme).toBe('light')

    main.documentElement.dataset.theme = 'dark'
    watch.fire()
    expect(popOut.documentElement.dataset.theme).toBe('dark')
    main.documentElement.dataset.theme = 'light'
    watch.fire()
    expect(popOut.documentElement.dataset.theme).toBe('light')
  })

  it('takes the theme away when the main page has none (the light tokens)', () => {
    const main = themed('dark')
    const popOut = themed()
    const watch = manualWatch()
    followTheme(main, popOut, watch.watch)
    delete main.documentElement.dataset.theme
    watch.fire()
    expect(popOut.documentElement.dataset.theme).toBeUndefined()
  })

  it('stops following when told to', () => {
    const main = themed('light')
    const popOut = themed()
    const watch = manualWatch()
    const stop = followTheme(main, popOut, watch.watch)
    stop()
    expect(watch.stopped()).toBe(1)
    main.documentElement.dataset.theme = 'dark'
    watch.fire()
    expect(popOut.documentElement.dataset.theme).toBe('light')
  })
})

describe('copyStylesheets (D-120)', () => {
  interface FakeElement {
    tagName: string
    rel?: string
    href?: string
    textContent?: string | null
  }

  /** The main page: Vite's build links its CSS; the dev server also injects <style> elements. */
  function mainPage(sheets: readonly FakeElement[]) {
    const queries: string[] = []
    return {
      queries,
      querySelectorAll: (selector: string) => {
        queries.push(selector)
        return sheets
      },
    } as unknown as Pick<Document, 'querySelectorAll'> & { queries: string[] }
  }

  function popOutPage() {
    const appended: FakeElement[] = []
    return {
      appended,
      createElement: (tagName: string): FakeElement => ({ tagName: tagName.toUpperCase() }),
      head: { append: (element: FakeElement) => appended.push(element) },
    } as unknown as Pick<Document, 'createElement' | 'head'> & { appended: FakeElement[] }
  }

  const LINK: FakeElement = { tagName: 'LINK', rel: 'stylesheet', href: 'http://localhost:4173/assets/index-abc.css' }
  const STYLE: FakeElement = { tagName: 'STYLE', textContent: '.popout { color: red }' }

  it('links each stylesheet at its absolute address, and copies no style text in the build', () => {
    const main = mainPage([LINK, STYLE])
    const popOut = popOutPage()
    copyStylesheets(main, popOut, { copyStyleText: false })
    expect(popOut.appended).toEqual([{ tagName: 'LINK', rel: 'stylesheet', href: 'http://localhost:4173/assets/index-abc.css' }])
    expect(main.queries).toEqual(['link[rel~="stylesheet"], style'])
  })

  it('in development, also copies the <style> elements Vite injects', () => {
    const popOut = popOutPage()
    copyStylesheets(mainPage([LINK, STYLE]), popOut, { copyStyleText: true })
    expect(popOut.appended).toEqual([
      { tagName: 'LINK', rel: 'stylesheet', href: 'http://localhost:4173/assets/index-abc.css' },
      { tagName: 'STYLE', textContent: '.popout { color: red }' },
    ])
  })
})

describe('measuredWithoutScrollbar (D-121, D-137)', () => {
  it('hides the page’s overflow while it measures, returns what was measured, and puts the page back', () => {
    const root = { style: { overflow: '' } }
    const seen: string[] = []
    const height = measuredWithoutScrollbar(root, () => {
      seen.push(root.style.overflow)
      return 165
    })
    expect([height, seen, root.style.overflow]).toEqual([165, ['hidden'], ''])
  })

  it('puts the page back even if measuring fails', () => {
    const root = { style: { overflow: 'auto' } }
    expect(() =>
      measuredWithoutScrollbar(root, () => {
        throw new Error('no layout')
      }),
    ).toThrow('no layout')
    expect(root.style.overflow).toBe('auto')
  })
})

/**
 * A stand-in pop-out window. resizeTo sets its outer size, `landsOff` px
 * larger than asked in both directions (Chrome 159 on Windows at pixel ratio
 * 1.2 lands 1 to 2 px off), its height capped at `maxHeight` (inner) as a
 * browser may; at once, or only at `applyLate()`. Each change fires a resize
 * event. It also has a resizeBy, only to see that Logbook never calls it.
 * Timeouts run when the test says.
 */
function fakeWindow({
  width = 320,
  height = 60,
  frame = 30,
  landsOff = 0,
  maxHeight = Infinity,
  late = false,
  resizeTo = true,
  throws = false,
} = {}) {
  const resizeToCalls: [number, number][] = []
  const resizeByCalls: [number, number][] = []
  const listeners = new Set<() => void>()
  const timeouts = new Map<number, () => void>()
  let nextTimeout = 1
  let pending: [number, number] | null = null
  let size = { outerWidth: width, outerHeight: height + frame, innerHeight: height }
  const set = (outerWidth: number, outerHeight: number): void => {
    const innerHeight = Math.min(maxHeight, outerHeight - frame)
    size = { outerWidth, outerHeight: innerHeight + frame, innerHeight }
    for (const listener of [...listeners]) {
      listener()
    }
  }
  const window: ResizableWindow & { resizeBy: (x: number, y: number) => void } = {
    get outerWidth() {
      return size.outerWidth
    },
    get outerHeight() {
      return size.outerHeight
    },
    get innerHeight() {
      return size.innerHeight
    },
    addEventListener: (_type: 'resize', listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: 'resize', listener: () => void) => listeners.delete(listener),
    setTimeout: (handler: () => void) => {
      timeouts.set(nextTimeout, handler)
      return nextTimeout++
    },
    clearTimeout: (id: number) => timeouts.delete(id),
    resizeBy: (x: number, y: number) => {
      resizeByCalls.push([x, y])
      set(size.outerWidth + x + landsOff, size.outerHeight + y + landsOff)
    },
    ...(resizeTo
      ? {
          resizeTo: (w: number, h: number) => {
            resizeToCalls.push([w, h])
            if (throws) {
              throw new DOMException('Not allowed.', 'NotAllowedError')
            }
            if (late) {
              pending = [w + landsOff, h + landsOff]
            } else {
              set(w + landsOff, h + landsOff)
            }
          },
        }
      : {}),
  }
  return {
    window,
    resizeToCalls,
    resizeByCalls,
    listeners,
    size: () => size,
    /** The browser applies a resize it was asked for earlier. */
    applyLate: () => {
      if (pending !== null) {
        const [w, h] = pending
        pending = null
        set(w, h)
      }
    },
    /** The user drags the window to a new outer size. */
    drag: (outerWidth: number, outerHeight: number) => set(outerWidth, outerHeight),
    /** Time passes: every pending timeout runs (RESIZE_SETTLE_MS and the like). */
    runTimeouts: () => {
      for (const [id, handler] of [...timeouts]) {
        timeouts.delete(id)
        handler()
      }
    },
  }
}

/** The 60 px bar and a 121.5 px section: Show more needs 182 px inside. */
const HEIGHTS = { bar: 60, section: 121.5 }

describe('popOutResizer (D-121, refined in the PR #18 review)', () => {
  it('Show more resizes to the home size, taller by what is missing; Show less back to the home size; never resizeBy', () => {
    const fake = fakeWindow()
    const resizer = popOutResizer(fake.window)
    resizer.showMore(HEIGHTS)
    expect(fake.size()).toEqual({ outerWidth: 320, outerHeight: 212, innerHeight: 182 })
    fake.runTimeouts()
    resizer.showLess()
    expect(fake.size()).toEqual({ outerWidth: 320, outerHeight: 90, innerHeight: 60 })
    expect(fake.resizeToCalls).toEqual([
      [320, 212],
      [320, 90],
    ])
    expect(fake.resizeByCalls).toEqual([])
  })

  it('ten rounds against a window that lands each resize 2 px larger, like Chrome: the same two sizes every round, and within 2 px of home', () => {
    const fake = fakeWindow({ landsOff: 2 })
    const resizer = popOutResizer(fake.window)
    for (let round = 0; round < 10; round++) {
      resizer.showMore(HEIGHTS)
      fake.runTimeouts()
      resizer.showLess()
      fake.runTimeouts()
      expect(Math.abs(fake.size().outerWidth - 320)).toBeLessThanOrEqual(2)
      expect(Math.abs(fake.size().outerHeight - 90)).toBeLessThanOrEqual(2)
    }
    expect(fake.resizeToCalls).toHaveLength(20)
    expect(new Set(fake.resizeToCalls.map(([w, h]) => `${w} × ${h}`))).toEqual(new Set(['320 × 212', '320 × 90']))
    expect(fake.resizeByCalls).toEqual([])
  })

  it('Logbook’s own resizes, even applied late, aren’t drags: the home size stays', () => {
    const fake = fakeWindow({ landsOff: 2, late: true })
    const resizer = popOutResizer(fake.window)
    resizer.showMore(HEIGHTS)
    fake.applyLate()
    resizer.showLess()
    fake.applyLate()
    fake.runTimeouts()
    resizer.showMore(HEIGHTS)
    fake.applyLate()
    expect(fake.resizeToCalls).toEqual([
      [320, 212],
      [320, 90],
      [320, 212],
    ])
  })

  it('a drag while the section is closed gives a new home at the next Show more', () => {
    const fake = fakeWindow({ landsOff: 2 })
    const resizer = popOutResizer(fake.window)
    resizer.showMore(HEIGHTS)
    fake.runTimeouts()
    resizer.showLess()
    fake.runTimeouts()
    fake.drag(400, 130) // 100 px inside
    resizer.showMore(HEIGHTS)
    fake.runTimeouts()
    resizer.showLess()
    expect(fake.resizeToCalls.slice(2)).toEqual([
      [400, 212],
      [400, 130],
    ])
  })

  it('a drag while the section is open is kept by Show less: it gives back only what Show more added, and that is the new home', () => {
    const fake = fakeWindow({ landsOff: 2 })
    const resizer = popOutResizer(fake.window)
    resizer.showMore(HEIGHTS) // asks 320 × 212, lands 322 × 214
    fake.runTimeouts()
    fake.drag(400, 300)
    resizer.showLess()
    expect(fake.resizeToCalls.at(-1)).toEqual([400, 178])
    fake.runTimeouts()
    // 400 × 178 (148 px inside) is the new home: Show more grows it by the 34 px still missing, Show less goes back to it.
    resizer.showMore(HEIGHTS)
    fake.runTimeouts()
    resizer.showLess()
    expect(fake.resizeToCalls.slice(2)).toEqual([
      [400, 212],
      [400, 178],
    ])
  })

  it('grows nothing, and gives nothing back, when the window is already big enough', () => {
    const fake = fakeWindow({ height: 300 })
    const resizer = popOutResizer(fake.window)
    resizer.showMore(HEIGHTS)
    fake.runTimeouts()
    resizer.showLess()
    expect(fake.resizeToCalls).toEqual([])
    expect(fake.size()).toEqual({ outerWidth: 320, outerHeight: 330, innerHeight: 300 })
  })

  it('the width is never changed by Logbook: the home’s, or the one dragged', () => {
    for (const width of [300, 320, 333, 500]) {
      const fake = fakeWindow({ width, landsOff: 2 })
      const resizer = popOutResizer(fake.window)
      for (let round = 0; round < 3; round++) {
        resizer.showMore(HEIGHTS)
        fake.runTimeouts()
        resizer.showLess()
        fake.runTimeouts()
      }
      expect(fake.resizeToCalls.every(([w]) => w === width)).toBe(true)
      fake.drag(width + 77, 100)
      resizer.showMore(HEIGHTS)
      fake.runTimeouts()
      fake.drag(width + 99, 400)
      resizer.showLess()
      expect(fake.resizeToCalls.slice(6).map(([w]) => w)).toEqual([width + 77, width + 99])
    }
  })

  it('a browser that caps the window: Show less still goes back to the home size', () => {
    const fake = fakeWindow({ maxHeight: 150 })
    const resizer = popOutResizer(fake.window)
    resizer.showMore(HEIGHTS)
    expect(fake.size().innerHeight).toBe(150)
    fake.runTimeouts()
    resizer.showLess()
    expect(fake.resizeToCalls).toEqual([
      [320, 212],
      [320, 90],
    ])
  })

  it('a capped window dragged while open gives back only what Show more added, from the size you left it at', () => {
    const fake = fakeWindow({ maxHeight: 150, late: true })
    const resizer = popOutResizer(fake.window)
    resizer.showMore(HEIGHTS)
    fake.applyLate() // 60 → 150 inside: 90 added
    fake.runTimeouts()
    fake.drag(320, 170) // 140 inside
    resizer.showLess()
    expect(fake.resizeToCalls.at(-1)).toEqual([320, 80])
  })

  it('carries on where the browser has no resizeTo, or refuses: the window stays, Show less asks nothing, the section scrolls', () => {
    const missing = fakeWindow({ resizeTo: false })
    const resizer = popOutResizer(missing.window)
    expect(() => resizer.showMore(HEIGHTS)).not.toThrow()
    expect(() => resizer.showLess()).not.toThrow()
    expect(missing.size().innerHeight).toBe(60)
    expect(missing.resizeByCalls).toEqual([])

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const refusing = fakeWindow({ throws: true })
    const refused = popOutResizer(refusing.window)
    expect(() => refused.showMore(HEIGHTS)).not.toThrow()
    expect(() => refused.showLess()).not.toThrow()
    expect(refusing.resizeToCalls).toEqual([[320, 212]])
    expect(refusing.size().innerHeight).toBe(60)
    expect(refusing.resizeByCalls).toEqual([])
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('stops measuring after RESIZE_SETTLE_MS: a resize after that is a drag, not Show more’s', () => {
    expect(RESIZE_SETTLE_MS).toBe(1000)
    const fake = fakeWindow({ late: true })
    const resizer = popOutResizer(fake.window)
    resizer.showMore(HEIGHTS)
    fake.runTimeouts()
    // Applied only after the settle time: a drag, and nothing Show more added.
    fake.applyLate()
    resizer.showLess()
    expect(fake.resizeToCalls).toEqual([[320, 212]])
    expect(fake.size().innerHeight).toBe(182)
  })

  it('stop() stops listening (the pop-out closing)', () => {
    const fake = fakeWindow({ late: true })
    const resizer = popOutResizer(fake.window)
    resizer.showMore(HEIGHTS)
    resizer.stop()
    expect(fake.listeners.size).toBe(0)
  })
})
