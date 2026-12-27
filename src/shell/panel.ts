/**
 * The sidebar in a narrow window (spec 6.3, 14; D-160): under 796 px it is a
 * panel over the page, opened with the button at the top left. This says when
 * it is open and where keyboard focus goes, as a pure function from what
 * happened, so the rules are tested here and the shell stays thin (D-69).
 */

/** Narrow windows. Sidebar.css and Shell.css use the same width; panel.test.ts keeps them in step. */
export const NARROW_QUERY = '(width < 796px)'

/** Where focus goes: the link to the page you're on (or the first link), or the button that opens the panel. */
export type PanelFocus = 'link' | 'button'

export interface Panel {
  readonly open: boolean
  /** Focus moves here once the page has rendered; null leaves it alone. */
  readonly focus: PanelFocus | null
}

export const PANEL_AT_REST: Panel = { open: false, focus: null }

export type PanelEvent =
  /** The button at the top left. */
  | { readonly type: 'open' }
  /** Esc, a click beside the panel, or a page picked in it. */
  | { readonly type: 'close' }
  /** Any other change of page, like Back. */
  | { readonly type: 'page_changed' }
  /** A message's Undo was used, which can be pressed over the panel (handoff 4.11). It says itself where focus goes. */
  | { readonly type: 'undone' }
  /** The window went past 796 px, with focus in the sidebar, in the buttons at the top left, or elsewhere. */
  | { readonly type: 'widened' | 'narrowed'; readonly focusIn: 'sidebar' | 'menu' | 'elsewhere' }

/**
 * The panel after an event. A close that finds nothing open changes nothing,
 * so in a wide window picking a page leaves focus on its link. The buttons at
 * the top left are gone in a wide window, and the sidebar in a narrow one, so
 * focus in the one that goes moves to the one that comes: it is never lost.
 */
export function panelStep(panel: Panel, event: PanelEvent): Panel {
  switch (event.type) {
    case 'open':
      return { open: true, focus: 'link' }
    case 'close':
    case 'page_changed':
      return panel.open ? { open: false, focus: 'button' } : panel
    case 'undone':
      return panel.open ? { open: false, focus: null } : panel
    case 'widened':
      return panel.open || event.focusIn === 'menu' ? { open: false, focus: event.focusIn === 'menu' ? 'link' : null } : panel
    case 'narrowed':
      return event.focusIn === 'sidebar' ? { open: false, focus: 'button' } : panel
  }
}

/** The parts of a key press the panel reads. A KeyboardEvent fits. */
export interface PanelKeyPress {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
}

/**
 * What a key press means while the panel is open:
 * - `close`: Esc closes the panel and nothing else, so an open "Discard this
 *   session?" behind it stays open.
 * - `hold`: a letter isn't passed on to the page. E, S and T open something
 *   behind the panel, where nothing can be reached.
 * - `pass`: anything else, Space included, which starts or pauses on Today
 *   with focus on a link as it does in a wide window. And every key with the
 *   cursor in the New tag field (`inField`), whose Esc closes only the field
 *   (D-186).
 */
export function panelKey(press: PanelKeyPress, inField = false): 'close' | 'hold' | 'pass' {
  if (inField) {
    return 'pass'
  }
  if (press.key === 'Escape') {
    return 'close'
  }
  const isLetter = press.key.length === 1 && press.key !== ' ' && !press.ctrlKey && !press.metaKey && !press.altKey
  return isLetter ? 'hold' : 'pass'
}
