import { describe, expect, it } from 'vitest'
import { copyStylesheets, followTheme, type ThemedDocument } from './popOutWindow.ts'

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
