import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyStylesheets, followTheme, RESIZE_SETTLE_MS, type ResizableWindow, resizePopOut, type ThemedDocument } from './popOutWindow.ts'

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

/**
 * A stand-in pop-out window: resizeBy changes its height (up to `maxHeight`,
 * as a browser may cap it), at once or only at the next `apply()`, which
 * fires a resize event; timeouts run when the test says.
 */
function fakeWindow({ height = 60, maxHeight = Infinity, late = false, resizeBy = true, throws = false } = {}) {
  const calls: [number, number][] = []
  const listeners = new Set<() => void>()
  const timeouts = new Map<number, () => void>()
  let nextTimeout = 1
  let pending = 0
  const fake = {
    innerHeight: height,
    addEventListener: (_type: 'resize', listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: 'resize', listener: () => void) => listeners.delete(listener),
    setTimeout: (handler: () => void) => {
      timeouts.set(nextTimeout, handler)
      return nextTimeout++
    },
    clearTimeout: (id: number) => timeouts.delete(id),
  }
  const apply = (by: number): void => {
    fake.innerHeight = Math.min(maxHeight, fake.innerHeight + by)
    for (const listener of [...listeners]) {
      listener()
    }
  }
  const window: ResizableWindow = {
    ...fake,
    get innerHeight() {
      return fake.innerHeight
    },
    ...(resizeBy
      ? {
          resizeBy: (x: number, y: number) => {
            calls.push([x, y])
            if (throws) {
              throw new DOMException('Not allowed.', 'NotAllowedError')
            }
            if (late) {
              pending += y
            } else {
              apply(y)
            }
          },
        }
      : {}),
  }
  return {
    window,
    calls,
    listeners,
    height: () => fake.innerHeight,
    /** The browser applies a resize it was asked for earlier. */
    applyLate: () => {
      const by = pending
      pending = 0
      apply(by)
    },
    /** The user drags the window by `by`. */
    drag: (by: number) => apply(by),
    runTimeouts: () => {
      for (const [id, handler] of [...timeouts]) {
        timeouts.delete(id)
        handler()
      }
    },
  }
}

describe('resizePopOut (D-121)', () => {
  it('asks the window for the resize at once, height only, and reports what it grew', () => {
    const fake = fakeWindow()
    const grown: number[] = []
    resizePopOut(fake.window, { width: 0, height: 122 }, (added) => grown.push(added))
    expect(fake.calls).toEqual([[0, 122]])
    expect(fake.height()).toBe(182)
    expect(grown.at(-1)).toBe(122)
  })

  it('asks nothing for a resize of zero (the window is already big enough)', () => {
    const fake = fakeWindow({ height: 446 })
    const grown: number[] = []
    resizePopOut(fake.window, { width: 0, height: 0 }, (added) => grown.push(added))
    expect(fake.calls).toEqual([])
    expect(grown).toEqual([])
  })

  it('measures a resize the browser applies a little later, and only what it gave when it caps the window', () => {
    const fake = fakeWindow({ late: true, maxHeight: 150 })
    const grown: number[] = []
    resizePopOut(fake.window, { width: 0, height: 122 }, (added) => grown.push(added))
    expect(grown).toEqual([0])
    fake.applyLate()
    expect(grown.at(-1)).toBe(90)
  })

  it('stops measuring after RESIZE_SETTLE_MS, so a later drag isn’t counted as Show more’s', () => {
    expect(RESIZE_SETTLE_MS).toBe(1000)
    const fake = fakeWindow({ late: true })
    const grown: number[] = []
    resizePopOut(fake.window, { width: 0, height: 122 }, (added) => grown.push(added))
    fake.runTimeouts()
    expect(fake.listeners.size).toBe(0)
    fake.applyLate()
    fake.drag(100)
    expect(grown).toEqual([0])
  })

  it('stops measuring when told to (Show less, or the pop-out closing)', () => {
    const fake = fakeWindow({ late: true })
    const grown: number[] = []
    const stop = resizePopOut(fake.window, { width: 0, height: 122 }, (added) => grown.push(added))
    stop()
    expect(fake.listeners.size).toBe(0)
    fake.applyLate()
    expect(grown).toEqual([0])
  })

  it('carries on where the browser has no resizeBy, or refuses: nothing grew, and the section scrolls', () => {
    const missing = fakeWindow({ resizeBy: false })
    const grown: number[] = []
    expect(() => resizePopOut(missing.window, { width: 0, height: 122 }, (added) => grown.push(added))).not.toThrow()
    expect(missing.height()).toBe(60)

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const refusing = fakeWindow({ throws: true })
    expect(() => resizePopOut(refusing.window, { width: 0, height: 122 }, (added) => grown.push(added))).not.toThrow()
    expect(refusing.calls).toEqual([[0, 122]])
    expect(refusing.height()).toBe(60)
    expect(grown).toEqual([])
    expect(refusing.listeners.size).toBe(0)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('Show less: shrinks by what it is given, with nothing to measure', () => {
    const fake = fakeWindow({ height: 182 })
    resizePopOut(fake.window, { width: 0, height: -122 })
    expect(fake.calls).toEqual([[0, -122]])
    expect(fake.height()).toBe(60)
    expect(fake.listeners.size).toBe(0)
  })
})
