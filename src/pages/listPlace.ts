/**
 * Where a list opens, of tags (handoff 4.7; D-186) or of presets (4.3; D-195):
 * under the tag or the preset's name that opens it, or above it where there is
 * no room under it, and how high the tag list can get (D-191). Pure functions
 * over sizes in pixels, so the rules are tested here; useListPlace.ts measures
 * and carries them out.
 */

/** Between a tag and its list (TagPicker.css has the same under the tag). */
export const LIST_GAP = 6
/** Between the preset's name and the list of presets (PresetList.css has the same). */
export const PRESETS_GAP = 8
/** What stays free between the list and the window's top or bottom (D-109). */
export const LIST_EDGE = 16

/** So many rows show at most: half of the sixth says that there are more, and they scroll (D-191; TagPicker.css and PresetList.css have the same). */
export const ROWS_SHOWN = 5.5

/** A tag list as it opens: its height, all of it, a row's height, how many rows it has now, and the most it can have. */
export interface OpenedList {
  readonly height: number
  readonly rowHeight: number
  readonly now: number
  readonly most: number
}

/** How high the list can get, whatever you type. */
export function tallestList({ height, rowHeight, now, most }: OpenedList): number {
  const heightOf = (count: number): number => Math.min(ROWS_SHOWN, count) * rowHeight
  return height - heightOf(now) + heightOf(most)
}

export interface ListHeights {
  /** How high the list is as it opens, all of it. */
  readonly opened: number
  /** How high it can get (tallestList). */
  readonly tallest: number
}

export interface ListSizes extends ListHeights {
  /** Where the top and the bottom of what opened it are in the window. */
  readonly tagTop: number
  readonly tagBottom: number
  /** Between that and the list. */
  readonly gap?: number
  readonly windowHeight: number
}

/**
 * Under the tag, as high as there is room (the styles see to that, also when
 * the page scrolls); or with its top `up` above the tag's, at most `maxHeight`
 * high, so its field stays where it is while the rows come and go. (The list
 * of presets has no field, and ends just above the name whatever is in it.)
 */
export type ListPlace = { readonly side: 'below' } | { readonly side: 'above'; readonly up: number; readonly maxHeight: number }

/**
 * - Under the tag, if it fits there however many rows it gets.
 * - Else above it, if all of it fits there as it opens. Its top goes no lower
 *   than where it still fits once it has its most rows.
 * - Else on the side with more room, and the rows scroll.
 */
export function listPlace({ tagTop, tagBottom, opened, tallest, gap = LIST_GAP, windowHeight }: ListSizes): ListPlace {
  const roomBelow = windowHeight - LIST_EDGE - (tagBottom + gap)
  const roomAbove = tagTop - gap - LIST_EDGE
  if (tallest <= roomBelow || (opened > roomAbove && roomBelow >= roomAbove)) {
    return { side: 'below' }
  }
  if (opened > roomAbove) {
    return { side: 'above', up: tagTop - LIST_EDGE, maxHeight: roomAbove }
  }
  const top = Math.max(LIST_EDGE, Math.min(tagTop - gap - opened, windowHeight - LIST_EDGE - tallest))
  return { side: 'above', up: tagTop - top, maxHeight: windowHeight - LIST_EDGE - top }
}
