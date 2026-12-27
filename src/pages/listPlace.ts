/**
 * Where the tag list opens (handoff 4.7; D-186): under its tag, or above it
 * where there is no room under it. A pure function over sizes in pixels, so the
 * rule is tested here; useListPlace.ts measures and carries it out.
 */

/** Between the tag and its list (TagPicker.css has the same under the tag). */
export const LIST_GAP = 6
/** What stays free between the list and the window's top or bottom (D-109). */
export const LIST_EDGE = 16

export interface ListSizes {
  /** Where the tag's top and bottom are in the window. */
  readonly tagTop: number
  readonly tagBottom: number
  /** How high the list is as it opens, all of it. */
  readonly opened: number
  /** How high it can get, whatever you type. */
  readonly tallest: number
  readonly windowHeight: number
}

/**
 * Under the tag, as high as there is room (the styles see to that, also when
 * the page scrolls); or with its top `up` above the tag's, at most `maxHeight`
 * high, so its field stays where it is while the rows come and go.
 */
export type ListPlace = { readonly side: 'below' } | { readonly side: 'above'; readonly up: number; readonly maxHeight: number }

/**
 * - Under the tag, if it fits there however many rows it gets.
 * - Else above it, if all of it fits there as it opens. Its top goes no lower
 *   than where it still fits once it has its most rows.
 * - Else on the side with more room, and the rows scroll.
 */
export function listPlace({ tagTop, tagBottom, opened, tallest, windowHeight }: ListSizes): ListPlace {
  const roomBelow = windowHeight - LIST_EDGE - (tagBottom + LIST_GAP)
  const roomAbove = tagTop - LIST_GAP - LIST_EDGE
  if (tallest <= roomBelow || (opened > roomAbove && roomBelow >= roomAbove)) {
    return { side: 'below' }
  }
  if (opened > roomAbove) {
    return { side: 'above', up: tagTop - LIST_EDGE, maxHeight: roomAbove }
  }
  const top = Math.max(LIST_EDGE, Math.min(tagTop - LIST_GAP - opened, windowHeight - LIST_EDGE - tallest))
  return { side: 'above', up: tagTop - top, maxHeight: windowHeight - LIST_EDGE - top }
}
