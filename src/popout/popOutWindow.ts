/**
 * The browser side of the pop-out window (spec 6.5; D-117, D-120): finding
 * the Document Picture-in-Picture API, and dressing the window's empty
 * document like the main tab's (the same stylesheets, the same theme as it
 * changes, the page's language and a title).
 *
 * The rules (when it may open, the size it opens at) are in
 * src/timer/popOut.ts, and its resizing is in popOutSizer.ts; this is only the
 * browser's part, checked in a headless browser.
 */

import { POP_OUT_WORDS, type PopOutSupport } from '../timer/popOut.ts'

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
 * whenever the main page's `data-theme` changes (a pick in Settings, or
 * the device's setting while that is Auto, D-155), as `watch` reports it.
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
