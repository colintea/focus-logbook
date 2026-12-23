/**
 * Where a dragged name belongs among the others (handoff 4.3; D-151, D-177):
 * the numbers behind src/pages/dragNames.ts, without a page.
 */

/** With a mouse a press becomes a drag this far from where it began, in px. */
export const DRAG_FROM = 5
/** On a touchscreen a name is lifted by holding it this long, in ms... */
export const HOLD_MS = 400
/** ...with the finger still, give or take this, in px. Moving sooner scrolls the page. */
export const HOLD_STILL = 10
/** After two names have changed places, nothing else does until the pointer has moved this far, in px. */
export const REST = 4
/** The others move aside, and the held one lands, in ms (handoff 3.4). */
export const ASIDE_MS = 240
export const LANDING_MS = 180

export interface Point {
  readonly x: number
  readonly y: number
}

/** A box on the page. */
export interface Box {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** `value`, or the end of the range it is past. The start wins if the range is empty. */
export function between(min: number, value: number, max: number): number {
  return Math.max(min, Math.min(value, max))
}

/**
 * The place of the held name, counted from 0: after every other name whose
 * middle the pointer has passed, in reading order. The names wrap, so one in
 * a row above the pointer's is passed whatever its middle is, and one in a row
 * below isn't. `others` are the names but the held one, in their order;
 * `row` is the box around all of them, and a pointer above or below it counts
 * as in the first or the last row.
 */
export function placeAt(pointer: Point, others: readonly Box[], row: Box): number {
  const y = between(row.top, pointer.y, row.top + row.height)
  return others.filter(({ left, top, width, height }) => y >= top && (y > top + height || pointer.x > left + width / 2)).length
}

/** `items` with the one at `from` moved to place `to`. */
export function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const rest = items.filter((_, index) => index !== from)
  return [...rest.slice(0, to), items[from], ...rest.slice(to)]
}
