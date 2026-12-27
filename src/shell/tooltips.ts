/**
 * When a button's tooltip shows (spec 6.3, 14; D-126, D-180), for every
 * tooltip of the main window but those of the grid's days, which have their
 * own rules (stats/heatGrid.ts). The old pop-out's are plain CSS until slice R11.
 *
 * Pure functions, with the clock passed in, so the rules are tested here
 * (D-69); followTooltips.ts tells them what happens in the browser and shows
 * the one they name. `Button` is whatever tells the buttons apart: the element
 * in the browser, a word in the tests.
 */

/** How long the mouse stays on a button before its tooltip shows, in ms. With the keyboard it shows at once. */
export const TOOLTIP_WAIT_MS = 600

/**
 * How long one still shows after the mouse has left its button, in ms, so the
 * mouse can get onto it: the straight way to the middle of a wide one is past
 * the button's side (WCAG 1.4.13). As long as the grid gives it (D-126).
 */
export const TOOLTIP_STAY_MS = 120

export interface Tooltips<Button> {
  /** The button the mouse is on, or whose tooltip it is on, since when, and whether its tooltip was hidden since. */
  readonly pointed: { readonly on: Button; readonly since: number; readonly hidden: boolean } | null
  /** The button the mouse has just left, whose tooltip showed: since when it was on it, and when it left. */
  readonly left: { readonly on: Button; readonly since: number; readonly at: number } | null
  /** The button with focus: whether it shows that (:focus-visible), whether its tooltip was hidden since, and whether another window is in front. */
  readonly focused: { readonly on: Button; readonly visible: boolean; readonly hidden: boolean; readonly away: boolean } | null
  /** Which of the two came to its button last: that one's tooltip shows, if both have one. */
  readonly last: 'pointed' | 'focused'
  /** The last press was a finger's: focus that moves because of it shows no tooltip. */
  readonly finger: boolean
}

export const NO_TOOLTIPS: Tooltips<never> = { pointed: null, left: null, focused: null, last: 'pointed', finger: false }

export type TooltipEvent<Button> =
  /** The mouse is on this button or its tooltip now, or on neither (null). Never a finger. */
  | { readonly type: 'point'; readonly on: Button | null; readonly at: number }
  /** This button has focus now, or something without a tooltip has (null). */
  | { readonly type: 'focus'; readonly on: Button | null; readonly visible: boolean }
  /** Another window came to the front, with focus still on its button here. */
  | { readonly type: 'window_left' }
  /** The button was pressed: with the mouse, a finger or a key. */
  | { readonly type: 'press'; readonly on: Button }
  | { readonly type: 'escape'; readonly at: number }
  /** What is being used: a finger came down, or the mouse or a key instead. */
  | { readonly type: 'input'; readonly finger: boolean }

/** Hides what shows, and what still waits. Each comes back only when the mouse or focus comes to a button anew. */
function hide<Button>(state: Tooltips<Button>): Tooltips<Button> {
  return {
    ...state,
    pointed: state.pointed && { ...state.pointed, hidden: true },
    left: null,
    focused: state.focused && { ...state.focused, hidden: true },
  }
}

export function tooltipStep<Button>(state: Tooltips<Button>, event: TooltipEvent<Button>): Tooltips<Button> {
  const { pointed, focused } = state
  switch (event.type) {
    case 'point': {
      const { on, at } = event
      if (on === (pointed?.on ?? null)) {
        // From the button onto its tooltip, say: it never left.
        return state
      }
      const stillLeft = staysFor(state, at) === null ? null : state.left
      const left = pointed !== null && tooltipShown(state, at) === pointed.on ? { on: pointed.on, since: pointed.since, at } : stillLeft
      if (on === null) {
        return { ...state, pointed: null, left }
      }
      if (on === left?.on) {
        // Back in time, on the tooltip it was on its way to: as if it never left.
        return { ...state, pointed: { on, since: left.since, hidden: false }, left: null, last: 'pointed' }
      }
      return { ...state, pointed: { on, since: at, hidden: false }, left, last: 'pointed' }
    }
    case 'focus':
      if (event.on === null) {
        return focused === null ? state : { ...state, focused: null }
      }
      if (focused !== null && focused.on === event.on) {
        // Back from another window: focus never left the button, so what was hidden stays hidden.
        return { ...state, focused: { ...focused, away: false } }
      }
      return { ...state, focused: { on: event.on, visible: event.visible && !state.finger, hidden: false, away: false }, last: 'focused' }
    case 'window_left':
      return focused === null ? state : { ...state, focused: { ...focused, away: true } }
    case 'press':
      return event.on === pointed?.on || event.on === focused?.on ? hide(state) : state
    case 'escape':
      return tooltipShown(state, event.at) === null ? state : hide(state)
    case 'input':
      return event.finger === state.finger ? state : { ...state, finger: event.finger }
  }
}

/** How long until the tooltip under the mouse is due, in ms: 0 once it is, null if there is none to wait for. */
function dueIn<Button>({ pointed }: Tooltips<Button>, at: number): number | null {
  return pointed === null || pointed.hidden ? null : Math.max(0, TOOLTIP_WAIT_MS - (at - pointed.since))
}

/** How long the tooltip of the button the mouse has just left still shows, in ms, or null if none does. */
function staysFor<Button>({ left }: Tooltips<Button>, at: number): number | null {
  const time = left === null ? 0 : TOOLTIP_STAY_MS - (at - left.at)
  return time > 0 ? time : null
}

/** How long until the clock alone changes what shows, in ms, or null if it won't. */
export function tooltipWait<Button>(state: Tooltips<Button>, at: number): number | null {
  const waits = [dueIn(state, at), staysFor(state, at)].filter((wait) => wait !== null && wait > 0) as number[]
  return waits.length === 0 ? null : Math.min(...waits)
}

/** The button whose tooltip shows, or null: never two. */
export function tooltipShown<Button>(state: Tooltips<Button>, at: number): Button | null {
  const { pointed, left, focused } = state
  const justLeft = staysFor(state, at) === null ? null : (left?.on ?? null)
  const underMouse = dueIn(state, at) === 0 ? (pointed?.on ?? null) : justLeft
  const withFocus = focused !== null && focused.visible && !focused.hidden && !focused.away ? focused.on : null
  return state.last === 'pointed' ? (underMouse ?? withFocus) : (withFocus ?? underMouse)
}
