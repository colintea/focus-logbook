/**
 * Where the menu in distraction-free opens (spec 6.11; D-188): under the bar,
 * and never so low that little of it is left. A pure function over sizes in
 * pixels, like listPlace.ts; BareMenu.tsx measures and carries it out.
 */

/** Between the bar and the menu. */
export const MENU_GAP = 10
/** What stays free between the menu and the bottom of the window. */
export const MENU_EDGE = 16
/** With less room than this it moves up. */
export const MENU_LEAST = 200

export interface MenuSizes {
  /** Where the bar ends in the window. */
  readonly barBottom: number
  /** How high the menu is, all of it. */
  readonly height: number
  readonly windowHeight: number
}

export interface MenuPlace {
  readonly top: number
  /** What is longer scrolls inside. */
  readonly maxHeight: number
}

export function menuPlace({ barBottom, height, windowHeight }: MenuSizes): MenuPlace {
  const end = windowHeight - MENU_EDGE
  const least = Math.min(MENU_LEAST, height)
  // In a window lower than that itself, or with the bar scrolled out of it, it still starts inside.
  const top = Math.max(MENU_EDGE, Math.min(barBottom + MENU_GAP, end - least))
  return { top, maxHeight: Math.max(0, end - top) }
}
