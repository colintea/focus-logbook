/**
 * Where a dragged preset belongs in its list (handoff 4.3; D-151, D-177,
 * D-195): the numbers behind src/pages/dragNames.ts, without a page.
 */

/** With a mouse a press becomes a drag this far from where it began, in px. */
export const DRAG_FROM = 5
/** On a touchscreen a row is lifted by holding it this long, in ms... */
export const HOLD_MS = 400
/** ...with the finger still, give or take this, in px. Moving sooner scrolls the list. */
export const HOLD_STILL = 10
/** After two rows have changed places, nothing else does until the held one has moved this far, in px. */
export const REST = 4
/** The others move aside, and the held one lands, in ms (handoff 3.4). */
export const ASIDE_MS = 240
export const LANDING_MS = 180
/** This near the top or the bottom of the list the pointer scrolls it, in px: by so many px, every so many ms. */
export const EDGE = 20
export const SCROLL_BY = 5
export const SCROLL_EVERY_MS = 16

export interface Point {
  readonly x: number
  readonly y: number
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** `value`, or the end of the range it is past. The start wins if the range is empty. */
export function between(min: number, value: number, max: number): number {
  return Math.max(min, Math.min(value, max))
}

/**
 * The place of the held row, counted from 0, by where its middle is from the
 * top of the first row: it changes places with another as soon as it is
 * halfway over it. All `count` rows are as high as each other.
 */
export function placeAt(middle: number, height: number, count: number): number {
  return between(0, Math.floor(middle / height), count - 1)
}

/** How far the list scrolls now, with the pointer at `y`: down is more than 0. */
export function edgeScroll(y: number, { top, bottom }: { readonly top: number; readonly bottom: number }): number {
  if (y < top + EDGE) {
    return -SCROLL_BY
  }
  return y > bottom - EDGE ? SCROLL_BY : 0
}

/** `items` with the one at `from` moved to place `to`. */
export function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const rest = items.filter((_, index) => index !== from)
  return [...rest.slice(0, to), items[from], ...rest.slice(to)]
}
