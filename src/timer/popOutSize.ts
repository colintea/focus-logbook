/**
 * How big the pop-out is (spec 6.5; D-121, D-157, D-189): what it grows to
 * when the notes or the presets slide out from under its card, when it
 * shrinks again, and what a drag means. A page may resize this window once for
 * each click or key press, and Esc doesn't count as one.
 *
 * A pure reducer, so these rules are tested here (D-69): each event gives the
 * next state and, at most, one size to ask the browser for. popOutSizer.ts
 * tells it what happens in the window and asks.
 *
 * Every size is worked out from the window's own size, the one it has with
 * nothing open, and never from the size it has now: Chrome on Windows lands
 * each resize a pixel or two off, and that would add up.
 */

import { POP_OUT_SIZE } from './popOut.ts'

/** A window's size in CSS pixels, as the browser gives it. A Window fits. */
export interface WindowSize {
  /** With the frame around the page: what a resize asks for. */
  readonly outerWidth: number
  readonly outerHeight: number
  /** The page alone. */
  readonly innerHeight: number
}

/** A size to ask the browser for, with the frame. */
export interface WindowTarget {
  readonly width: number
  readonly height: number
}

/** The most that slides out, in px: 10 lines of a note. The rest scrolls under the card. */
export const MOST_PAPER = 251

/** From this height on, with nothing open, the pop-out has its tall layout (PopOut.css has it too). */
export const TALL_FROM = 245

/** With less room than this under the card nothing can be read there: then the whole pop-out scrolls. */
const LEAST_PAPER = 60

/** Browsers don't let a page make a window lower than this, with its frame. You can drag it a little lower. */
const LEAST_ASKED = 100

/** The browser may land a resize a pixel or two off: this close, it is the size that was asked for. */
const LANDS_WITHIN = 4

/** What slides out, measured with the small layout on. */
export interface PaperHeights {
  /** The card by itself, as high as what is in it. */
  readonly card: number
  /** All of the note, or of the presets, of which more than five and a half scroll. */
  readonly paper: number
}

export interface Sizing {
  /** The window's own size: read as it first opens something, and after a drag. */
  readonly own: WindowSize | null
  /** Something is open. */
  readonly open: boolean
  /**
   * What is going on:
   * - `rest`: nothing is open, and the window has its own size.
   * - `growing`: it was asked to grow, and the paper waits until it has.
   * - `out`: something is open, and the window has the size for it.
   * - `sliding`: the paper slides in, or a smaller one takes its place. The window shrinks after that.
   * - `shrinking`: it was asked to shrink.
   * - `late`: the browser refused that, so it is asked again at the next click or key.
   */
  readonly phase: 'rest' | 'growing' | 'out' | 'sliding' | 'shrinking' | 'late'
  /** The outer height last asked for, or the one you dragged it to; and what it was before that. */
  readonly at: number
  readonly was: number
  /** The page's height with nothing open: its own size's, which every sum starts from. */
  readonly before: number
  /**
   * The page's height as something was opened: while anything is open, the
   * card keeps to that. A pixel or two from `before` after a resize that
   * landed off, which must not move the buttons.
   */
  readonly stood: number
  /** How high the card is while something is open. */
  readonly card: number
  /** What is out, up to MOST_PAPER. */
  readonly paper: number
  /** How much what is open asks for on top of the window's own size, and how much of it the browser gave. */
  readonly asks: number
  readonly added: number
  /** There is hardly room under the card, so the whole pop-out scrolls. */
  readonly scrolls: boolean
}

export const SIZE_AT_REST: Sizing = Object.freeze({ own: null, open: false, phase: 'rest', at: 0, was: 0, before: 0, stood: 0, card: 0, paper: 0, asks: 0, added: 0, scrolls: false })

export type SizeEvent =
  /** The notes or the presets were opened, from nothing or from one to the other. */
  | ({ readonly type: 'opened' } & PaperHeights)
  | { readonly type: 'closed' }
  /** The slide that began with one of the two is over. */
  | { readonly type: 'slid' }
  /** The browser refused the resize just asked for. */
  | { readonly type: 'refused' }
  /** A click or a key in the pop-out has done what it does. */
  | { readonly type: 'pressed' }
  /** The window has another size. `ours`: because of the resize asked for, and not of a drag. */
  | { readonly type: 'resized'; readonly ours: boolean }
  /** No more is to come of the resize asked for. */
  | { readonly type: 'settled' }

export interface SizeStep {
  readonly sizing: Sizing
  readonly resize: WindowTarget | null
}

const step = (sizing: Sizing, resize: WindowTarget | null = null): SizeStep => ({ sizing, resize })

/** The window's own size, `added` higher. */
function sizeWith(own: WindowSize, added: number): WindowTarget {
  return { width: own.outerWidth, height: Math.max(LEAST_ASKED, own.outerHeight + added) }
}

const isNear = (height: number, other: number): boolean => Math.abs(height - other) <= LANDS_WITHIN

/** Is there too little room under the card for what is open? */
function hasNoRoom({ open, card, paper }: Sizing, { innerHeight }: WindowSize): boolean {
  return open && innerHeight - card < Math.min(paper, LEAST_PAPER)
}

/** Nothing is open, and the window is back at its own size. */
const resting = (sizing: Sizing): Sizing => ({ ...sizing, phase: 'rest', scrolls: false })

/** The window as it is now is what `sizing` was waiting for, or the browser gave less. */
function landed(sizing: Sizing, now: WindowSize): Sizing {
  const { own, open, asks } = sizing
  if (own === null || !open) {
    return resting(sizing)
  }
  const added = Math.min(asks, Math.max(0, now.outerHeight - own.outerHeight))
  return { ...sizing, phase: 'out', added, scrolls: hasNoRoom(sizing, now) }
}

function onOpened(sizing: Sizing, { card: natural, paper: all }: PaperHeights, now: WindowSize): SizeStep {
  const own = sizing.own ?? now
  // From one to the other, or while the window still has to shrink, the card stays as it is.
  const isNew = sizing.phase === 'rest'
  const before = isNew ? own.innerHeight : sizing.before
  const stood = isNew ? now.innerHeight : sizing.stood
  // Under the tall layout's height the card keeps the height it has, so nothing on it moves.
  const card = isNew ? Math.max(Math.ceil(natural), stood < TALL_FROM ? before : 0) : sizing.card
  const paper = Math.min(MOST_PAPER, Math.ceil(all))
  const asks = Math.max(0, card + paper - before)
  const at = isNew ? own.outerHeight : sizing.at
  const next: Sizing = { ...sizing, own, open: true, before, stood, card, paper, asks, added: asks, at }
  const target = sizeWith(own, asks)
  if (target.height > at && !isNear(target.height, at)) {
    return step({ ...next, phase: 'growing', scrolls: false, at: target.height, was: at }, target)
  }
  // A smaller paper takes the place of a larger one: the window shrinks once that has slid in.
  return step({ ...next, phase: isNear(target.height, at) ? 'out' : 'sliding', scrolls: hasNoRoom(next, now) })
}

function onSlid(sizing: Sizing): SizeStep {
  const { own, open, asks, at } = sizing
  if (sizing.phase !== 'sliding' || own === null) {
    return step(sizing)
  }
  const target = sizeWith(own, open ? asks : 0)
  if (!isNear(target.height, at)) {
    return step({ ...sizing, phase: 'shrinking', at: target.height, was: at }, target)
  }
  return step(open ? { ...sizing, phase: 'out' } : resting(sizing))
}

/** A drag (S6): that is its own size now, less what is open. */
function onDragged(sizing: Sizing, now: WindowSize): Sizing {
  const { open, added, phase } = sizing
  if (!open) {
    // While the paper still slides in, the small layout stays until it has.
    const next: Sizing = { ...sizing, own: now, at: now.outerHeight }
    return phase === 'sliding' ? next : resting(next)
  }
  // Closing gives back what opening added, and never makes it lower than it opens.
  const frame = now.outerHeight - now.innerHeight
  const innerHeight = Math.max(POP_OUT_SIZE.height, now.innerHeight - added)
  const own: WindowSize = { outerWidth: now.outerWidth, outerHeight: innerHeight + frame, innerHeight }
  return { ...sizing, own, at: now.outerHeight, phase: 'out', scrolls: hasNoRoom(sizing, now) }
}

/** The pop-out's size after something happened, with the window as it is now, and the size to ask for, if any. */
export function sizeStep(sizing: Sizing, event: SizeEvent, now: WindowSize): SizeStep {
  const { own, open, phase } = sizing
  switch (event.type) {
    case 'opened':
      return onOpened(sizing, event, now)
    case 'closed':
      return step(open ? { ...sizing, open: false, phase: 'sliding' } : sizing)
    case 'slid':
      return onSlid(sizing)
    case 'refused': {
      // It is as it was: it still has to shrink, or nothing was added.
      const { was } = sizing
      if (phase === 'shrinking') {
        return step({ ...sizing, phase: 'late', at: was })
      }
      const added = Math.max(0, was - (own ?? now).outerHeight)
      return step(phase === 'growing' ? { ...sizing, phase: 'out', at: was, asks: added, added, scrolls: hasNoRoom(sizing, now) } : sizing)
    }
    case 'pressed': {
      if (phase !== 'late' || own === null) {
        return step(sizing)
      }
      const target = sizeWith(own, open ? sizing.asks : 0)
      return step({ ...sizing, phase: 'shrinking', at: target.height, was: sizing.at }, target)
    }
    case 'resized':
      if (!event.ours) {
        return step(onDragged(sizing, now))
      }
      if (phase === 'growing' || phase === 'out' || (phase === 'shrinking' && isNear(now.outerHeight, sizing.at))) {
        return step(landed(sizing, now))
      }
      return step(sizing)
    case 'settled':
      if (phase === 'shrinking' && isNear(now.outerHeight, sizing.was)) {
        return step({ ...sizing, phase: 'late', at: sizing.was }) // The browser neither shrank it nor said no.
      }
      return step(phase === 'growing' || phase === 'shrinking' ? landed(sizing, now) : sizing)
  }
}

/**
 * Is a new size of the window a drag, while the browser may still be at the
 * resizes in `asked`, the last one last? It is once the window has been where
 * that one takes it, whichever way it landed, and is now at none of them: two
 * presses in a row may ask for the second before the first has landed.
 */
export function isDragAfter(asked: readonly WindowTarget[], last: WindowSize, now: WindowSize): boolean {
  const isAt = (size: WindowSize) => (target: WindowTarget) => isNear(size.outerHeight, target.height) && isNear(size.outerWidth, target.width)
  return asked.slice(-1).every(isAt(last)) && !asked.some(isAt(now))
}

/**
 * With no resize event since `last`: has the window only been moved? Where the
 * screen isn't at 100 %, Chrome rounds the outer size a pixel up or down with
 * each place. That is no drag, or it would add up (S4).
 */
export function isOnlyMoved(last: WindowSize, now: WindowSize): boolean {
  return now.innerHeight === last.innerHeight && Math.abs(now.outerHeight - last.outerHeight) <= 1 && Math.abs(now.outerWidth - last.outerWidth) <= 1
}

/** What the pop-out draws by. */
export interface SizeView {
  /** Nothing is open and the window has its own size: the card fills it, and may be the tall one. */
  readonly atRest: boolean
  /** The paper may slide out: the window is as high as it gets for it. */
  readonly slidesOut: boolean
  /** The page's height the card keeps to while it isn't at rest: what its clock is worked out from. */
  readonly ownHeight: number
  /** The card's least height then. */
  readonly cardHeight: number
  readonly scrolls: boolean
}

export function sizeView({ open, phase, stood, scrolls }: Sizing): SizeView {
  return { atRest: phase === 'rest', slidesOut: open && phase !== 'growing', ownHeight: stood, cardHeight: stood < TALL_FROM ? stood : 0, scrolls }
}
