/**
 * The browser side of the pop-out window (spec 6.5; D-117, D-120, D-121):
 * finding the Document Picture-in-Picture API, dressing the window's empty
 * document like the main tab's (the same stylesheets, the same theme as it
 * changes, the page's language and a title), and resizing it for Show more
 * and Show less.
 *
 * The rules (when it may open, what it shows) are in src/timer/popOut.ts;
 * this is only the browser's part, checked in a headless browser.
 */

import {
  addedByShowMore,
  homeAtShowMore,
  POP_OUT_WORDS,
  type PopOutHeights,
  type PopOutSize,
  type PopOutSupport,
  type PopOutTarget,
  showLessPlan,
  showMoreGrowth,
  showMoreTarget,
} from '../timer/popOut.ts'

/** The part of the Document Picture-in-Picture API Logbook uses (Chrome and Edge 116+, Firefox 151+). */
export interface DocumentPictureInPicture {
  /** Opens the always-on-top window; needs a click or key press. One per tab: a second call closes the first window. */
  readonly requestWindow: (options?: {
    readonly width?: number
    readonly height?: number
    /** Chrome and Edge 130+: open at the size asked for, not the one the last window closed at. */
    readonly preferInitialWindowPlacement?: boolean
  }) => Promise<Window>
}

/** The API, where the browser has it. */
export function pictureInPicture(): DocumentPictureInPicture | undefined {
  if (typeof window === 'undefined') {
    return undefined // Server rendering (the smoke tests).
  }
  return (window as Window & { documentPictureInPicture?: DocumentPictureInPicture }).documentPictureInPicture
}

/** What this browser offers for the pop-out (D-119). */
export function popOutSupport(): PopOutSupport {
  return {
    apiPresent: pictureInPicture() !== undefined,
    secureContext: typeof window !== 'undefined' && window.isSecureContext,
  }
}

/**
 * Copies the main page's stylesheets into the pop-out's document (D-120):
 * each `<link rel="stylesheet">` as a new link to the same address, never as
 * style text, so a Content Security Policy without inline styles (phase 4)
 * needs no exception. The fonts load the same way, from the stylesheet that
 * declares them. In development only, Vite injects each imported CSS file as
 * a `<style>` element; those are copied as they are (`copyStyleText`), since
 * there is no CSP there. The production build has none.
 */
export function copyStylesheets(
  from: Pick<Document, 'querySelectorAll'>,
  to: Pick<Document, 'createElement' | 'head'>,
  { copyStyleText }: { readonly copyStyleText: boolean },
): void {
  for (const sheet of from.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel~="stylesheet"], style')) {
    if (sheet.tagName === 'LINK') {
      const link = to.createElement('link')
      link.rel = 'stylesheet'
      // The absolute address: the pop-out's document has no address of its own to resolve against.
      link.href = (sheet as HTMLLinkElement).href
      to.head.append(link)
    } else if (copyStyleText) {
      const style = to.createElement('style')
      style.textContent = sheet.textContent
      to.head.append(style)
    }
  }
}

/** The part of a document the theme lives on: `<html>`'s data-theme (D-53). */
export interface ThemedDocument {
  readonly documentElement: { readonly dataset: DOMStringMap }
}

/** Puts the main page's theme on the pop-out's `<html>`, or takes it away if the main page has none (light). */
function copyTheme(from: ThemedDocument, to: ThemedDocument): void {
  const theme = from.documentElement.dataset.theme
  if (theme === undefined) {
    delete to.documentElement.dataset.theme
  } else {
    to.documentElement.dataset.theme = theme
  }
}

/** Calls `onChange` whenever the main page's `data-theme` changes; returns the function that stops. */
export type ThemeWatch = (onChange: () => void) => () => void

/** Watches `<html>`'s data-theme with a MutationObserver. */
function watchThemeAttribute(document: Document): ThemeWatch {
  return (onChange) => {
    const observer = new MutationObserver(onChange)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }
}

/**
 * Keeps the pop-out's theme the same as the main page's (D-117): now, and
 * whenever the main page's `data-theme` changes (the theme toggle, or the
 * device setting while no choice is saved, D-53), as `watch` reports it.
 * Returns the function that stops following.
 */
export function followTheme(from: ThemedDocument, to: ThemedDocument, watch: ThemeWatch): () => void {
  copyTheme(from, to)
  return watch(() => copyTheme(from, to))
}

/** Dresses the pop-out's empty document like the main page (D-120). Returns the function that stops following the theme. */
export function preparePopOutDocument(from: Document, to: Document, { copyStyleText }: { readonly copyStyleText: boolean }): () => void {
  to.title = POP_OUT_WORDS.windowTitle
  to.documentElement.lang = from.documentElement.lang
  to.body.className = 'popout-body'
  copyStylesheets(from, to, { copyStyleText })
  return followTheme(from, to, watchThemeAttribute(from))
}

/**
 * Runs `measure` with the pop-out page's scrollbar out of the layout, then
 * puts it back, all before anything is drawn. Show more measures the section
 * while the window is still the bar's 60 px, so the page scrolls, and on
 * Windows the scrollbar takes 15 px of the 320: a label that fits on one line
 * in the open window would wrap here, and the window would open too tall
 * (D-121, D-137).
 */
export function measuredWithoutScrollbar<T>(root: { readonly style: Pick<CSSStyleDeclaration, 'overflow'> }, measure: () => T): T {
  const before = root.style.overflow
  root.style.overflow = 'hidden'
  try {
    return measure()
  } finally {
    root.style.overflow = before
  }
}

/**
 * How long after Logbook's own resizeTo a resize event still counts as its
 * doing: the browser may apply the resize a little later. A resize event
 * after that is a drag (D-121).
 */
export const RESIZE_SETTLE_MS = 1000

/** The part of the pop-out's window resizing uses. A Window fits. */
export interface ResizableWindow {
  readonly outerWidth: number
  readonly outerHeight: number
  readonly innerHeight: number
  /** Missing where the browser can't resize the window. Logbook never uses resizeBy (D-121). */
  readonly resizeTo?: (width: number, height: number) => void
  readonly addEventListener: (type: 'resize', listener: () => void) => void
  readonly removeEventListener: (type: 'resize', listener: () => void) => void
  readonly setTimeout: (handler: () => void, timeout: number) => number
  readonly clearTimeout: (id: number) => void
}

/** Show more's and Show less's resizing of one pop-out window. */
export interface PopOutResizer {
  /** Show more, with the section just drawn and measured: grows the window to its size from the home size. */
  readonly showMore: (heights: PopOutHeights) => void
  /** Show less: back to the home size, or, after a drag while open, gives back what Show more added. */
  readonly showLess: () => void
  /** Stops listening (the pop-out closing). */
  readonly stop: () => void
}

const NOTHING_TO_STOP = (): void => undefined

/**
 * Resizes the pop-out for Show more and Show less (D-121, refined in the
 * PR #18 review). Call showMore and showLess inside the click or key press,
 * with nothing awaited before them: a page may resize this window only from
 * one.
 *
 * Every size is absolute (resizeTo, outer sizes), worked out in popOut.ts
 * from a remembered home size, never a change added to the current size
 * (resizeBy): Chrome on Windows lands each resize a pixel or two off, and
 * changes would add those errors up.
 *
 * This part tells a drag from Logbook's own resizes: a resize event within
 * RESIZE_SETTLE_MS of its resizeTo is Logbook's; any other is a drag. It
 * measures what Show more actually added (at once, and at each resize event
 * for RESIZE_SETTLE_MS, since the browser may apply it later). Where the
 * browser has no resizeTo, or refuses (throws), the window stays as it is
 * and the section scrolls.
 */
export function popOutResizer(window: ResizableWindow): PopOutResizer {
  let home: PopOutSize | null = null
  let dragged = false
  let settling = false
  let settleTimeout: number | null = null
  let added = 0
  let stopMeasuring = NOTHING_TO_STOP

  const sizeNow = (): PopOutSize => ({ outerWidth: window.outerWidth, outerHeight: window.outerHeight, innerHeight: window.innerHeight })

  function onResize(): void {
    if (!settling) {
      dragged = true
    }
  }
  window.addEventListener('resize', onResize)

  function endSettling(): void {
    if (settleTimeout !== null) {
      window.clearTimeout(settleTimeout)
      settleTimeout = null
    }
    settling = false
  }

  /** Resizes the window to `target`; false where the browser can't or won't. */
  function resizeTo(target: PopOutTarget): boolean {
    if (typeof window.resizeTo !== 'function') {
      return false
    }
    endSettling()
    settling = true
    settleTimeout = window.setTimeout(endSettling, RESIZE_SETTLE_MS)
    try {
      window.resizeTo(target.width, target.height)
    } catch (error) {
      // The browser refused: the section opens or closes anyway, and the window scrolls (D-121).
      console.warn('The pop-out window could not be resized.', error)
      endSettling()
      return false
    }
    return true
  }

  function measureAdded(asked: number, before: number): () => void {
    const measure = (): void => {
      added = addedByShowMore(asked, before, window.innerHeight)
    }
    measure()
    window.addEventListener('resize', measure)
    const timeout = window.setTimeout(stop, RESIZE_SETTLE_MS)
    function stop(): void {
      window.removeEventListener('resize', measure)
      window.clearTimeout(timeout)
    }
    return stop
  }

  return {
    showMore(heights) {
      stopMeasuring()
      stopMeasuring = NOTHING_TO_STOP
      const now = sizeNow()
      home = homeAtShowMore(home, dragged, now)
      dragged = false
      added = 0
      const target = showMoreTarget(home, heights)
      if (target !== null && resizeTo(target)) {
        stopMeasuring = measureAdded(showMoreGrowth(home, heights), now.innerHeight)
      }
    },
    showLess() {
      stopMeasuring()
      stopMeasuring = NOTHING_TO_STOP
      if (home === null) {
        return // Show more never ran: nothing to give back.
      }
      const plan = showLessPlan(home, dragged, sizeNow(), added)
      home = plan.home
      dragged = false
      added = 0
      if (plan.target !== null) {
        resizeTo(plan.target)
      }
    },
    stop() {
      stopMeasuring()
      stopMeasuring = NOTHING_TO_STOP
      endSettling()
      window.removeEventListener('resize', onResize)
    },
  }
}
