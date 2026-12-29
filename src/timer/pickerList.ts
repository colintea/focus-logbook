/**
 * What the tag list (tagPicker.ts) does with its rows (D-101, D-107, D-186,
 * D-191): which tags a typed text finds and in what order, where the highlight
 * stands when rows come and go, how Up and Down move it, and the events of its
 * field and its rows.
 *
 * Pure, like the reducer that uses it (D-69).
 */

import { nameIncludes, nameStartsWith, sameName } from './names.ts'

/** What the field and the list report: typing, Up and Down, Enter, a press on a row, and the ways to close (D-101, D-107). */
export type PickerListEvent =
  | { readonly type: 'text'; readonly text: string }
  /** Down (1) or Up (-1). */
  | { readonly type: 'move'; readonly by: 1 | -1 }
  | { readonly type: 'enter' }
  /** A press on a row. */
  | { readonly type: 'pick'; readonly key: string }
  /** Esc, Tab or Shift+Tab, or a press outside the list (whose click it swallows, so it does nothing else). */
  | { readonly type: 'close'; readonly how: 'escape' | 'tab' | 'outside' }

export interface FoundItems<Item> {
  /** The ones whose name starts with the text, then the others that contain it, ignoring case, both in their order (D-191). */
  readonly found: readonly Item[]
  /** One of them has exactly that name, so it can't be added. */
  readonly isNamed: boolean
}

/** What `typed` finds, compared as names are: a match anywhere, ignoring case and the spaces at its ends (names.ts). */
export function itemsFound<Item extends { readonly name: string }>(items: readonly Item[], typed: string): FoundItems<Item> {
  const starting = items.filter(({ name }) => nameStartsWith(name, typed))
  const others = items.filter(({ name }) => nameIncludes(name, typed) && !nameStartsWith(name, typed))
  return { found: [...starting, ...others], isNamed: items.some(({ name }) => sameName(name, typed)) }
}

interface Keyed {
  readonly key: string
}

/**
 * The highlight as it stands with these rows: the stored one, or the first
 * row if that row has gone (D-107). None (null) stays none until you type or
 * press an arrow key (D-186): `typing` says that there is text in the field,
 * and then the first row has it.
 */
export function highlightIn(rows: readonly Keyed[], highlight: string | null, typing: boolean): string | null {
  if (highlight === null && !typing) {
    return null
  }
  return rows.some(({ key }) => key === highlight) ? highlight : (rows.at(0)?.key ?? null)
}

/**
 * The row Up or Down moves the highlight to, stopping at the ends. With none
 * highlighted it goes from the row `from`, the current choice, and to the
 * first row without one (D-186). Null with no rows.
 */
export function movedHighlight(rows: readonly Keyed[], highlight: string | null, from: string | null, by: 1 | -1): string | null {
  const index = rows.findIndex(({ key }) => key === (highlight ?? from))
  return rows.at(index === -1 ? 0 : Math.min(Math.max(index + by, 0), rows.length - 1))?.key ?? null
}
