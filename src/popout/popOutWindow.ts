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

import { addedByShowMore, POP_OUT_WORDS, type PopOutResize, type PopOutSupport } from '../timer/popOut.ts'

/** The part of the Document Picture-in-Picture API Logbook uses (Chrome and Edge 116+, Firefox 151+). */
export interface DocumentPictureInPicture {
  /** Opens the always-on-top window; needs a click or key press. One per tab: a second call closes the first window. */
  readonly requestWindow: (options?: { readonly width?: number; readonly height?: number }) => Promise<Window>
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
 * How long after Show more's resize a change of the window's height still
 * counts as its doing: the browser may apply the resize a little later. A
 * size dragged after that is the user's, and Show less leaves it alone.
 */
export const RESIZE_SETTLE_MS = 1000

/** The part of the pop-out's window a resize uses. A Window fits. */
export interface ResizableWindow {
  readonly innerHeight: number
  /** Missing where the browser can't resize the window. */
  readonly resizeBy?: (x: number, y: number) => void
  readonly addEventListener: (type: 'resize', listener: () => void) => void
  readonly removeEventListener: (type: 'resize', listener: () => void) => void
  readonly setTimeout: (handler: () => void, timeout: number) => number
  readonly clearTimeout: (id: number) => void
}

const NOTHING_TO_STOP = (): void => undefined

/**
 * Resizes the pop-out by `resize` (sectionResize, D-121), at once: call it
 * inside the click or key press, with nothing awaited before it, because a
 * page may resize this window only from one. Where the browser has no
 * resizeBy, or refuses (throws), the window stays as it is and the section
 * scrolls. Nothing is asked for a resize of zero.
 *
 * With `onGrown`, it reports what the window actually grew
 * (addedByShowMore): at once, and again at each resize event for
 * RESIZE_SETTLE_MS, since the browser may apply it later. Returns the
 * function that stops listening.
 */
export function resizePopOut(window: ResizableWindow, resize: PopOutResize, onGrown?: (added: number) => void): () => void {
  if (resize.width === 0 && resize.height === 0) {
    return NOTHING_TO_STOP
  }
  const before = window.innerHeight
  try {
    if (typeof window.resizeBy !== 'function') {
      return NOTHING_TO_STOP
    }
    window.resizeBy(resize.width, resize.height)
  } catch (error) {
    // The browser refused: the section opens or closes anyway, and the window scrolls (D-121).
    console.warn('The pop-out window could not be resized.', error)
    return NOTHING_TO_STOP
  }
  if (onGrown === undefined) {
    return NOTHING_TO_STOP
  }
  const measure = (): void => onGrown(addedByShowMore(resize, before, window.innerHeight))
  measure()
  window.addEventListener('resize', measure)
  const timeout = window.setTimeout(stop, RESIZE_SETTLE_MS)
  function stop(): void {
    window.removeEventListener('resize', measure)
    window.clearTimeout(timeout)
  }
  return stop
}
