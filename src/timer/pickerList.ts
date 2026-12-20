/**
 * What the timer's tag picker (tagPicker.ts; D-101, D-107) and the Stats tag
 * filter (stats/filterPicker.ts; D-130) share: which rows a typed text keeps,
 * where the highlight stands when rows come and go, how Up and Down move it,
 * and the events of the picker's field and list. The two differ only in their
 * rows, their words and what a pick does; the timer's picker adds a Create
 * row, the filter has none (D-130: a filter only picks).
 *
 * Pure, like the reducers that use it (D-69).
 */

import { nameIncludes, sameName, trimName } from './names.ts'

/** What the field and the list report: typing, Up and Down, Enter, a press on a row, and the ways to close (D-101, D-107). */
export type PickerListEvent =
  | { readonly type: 'text'; readonly text: string }
  /** Down (1) or Up (-1). */
  | { readonly type: 'move'; readonly by: 1 | -1 }
  | { readonly type: 'enter' }
  /** A press on a row. */
  | { readonly type: 'pick'; readonly key: string }
  /** Esc, Tab or Shift+Tab, or a press outside the picker (whose click it swallows, so it does nothing else). */
  | { readonly type: 'close'; readonly how: 'escape' | 'tab' | 'outside' }

export interface PickerRowsOptions<Item, Row> {
  /** An item's name, which typing filters on (names.ts: a match anywhere, ignoring case). */
  readonly nameOf: (item: Item) => string
  /** The row for an item. */
  readonly row: (item: Item) => Row
  /** Rows shown only with nothing typed: before the items ("No tag", "All tags") and after them ("No tag"). */
  readonly first: readonly Row[]
  readonly last: readonly Row[]
  /**
   * The Create row, last, while the typed name (spaces at its ends removed)
   * matches no item exactly: the timer's picker (D-101). Null for none: the
   * Stats filter (D-130).
   */
  readonly createRow: ((typed: string) => Row) | null
}

/**
 * The rows for the typed text (D-101, D-130): with nothing typed, the first
 * rows, every item and the last rows; while typing, the items whose name
 * contains the text, ignoring case, then the Create row if there is one and
 * no item has exactly that name.
 */
export function pickerRows<Item, Row>(text: string, items: readonly Item[], options: PickerRowsOptions<Item, Row>): Row[] {
  const { nameOf, row, first, last, createRow } = options
  const typed = trimName(text)
  if (typed === '') {
    return [...first, ...items.map(row), ...last]
  }
  const rows = items.filter((item) => nameIncludes(nameOf(item), typed)).map(row)
  if (createRow !== null && !items.some((item) => sameName(nameOf(item), typed))) {
    rows.push(createRow(typed))
  }
  return rows
}

/** The highlight as it stands with these rows: the stored one, or the first row if that row has gone (D-107); null with no rows. */
export function highlightIn(rows: readonly { readonly key: string }[], highlight: string): string | null {
  if (rows.some((row) => row.key === highlight)) {
    return highlight
  }
  return rows.at(0)?.key ?? null
}

/** The row Up or Down moves the highlight to, stopping at the ends; null with no rows. */
export function movedHighlight(rows: readonly { readonly key: string; readonly highlighted: boolean }[], by: 1 | -1): string | null {
  const index = rows.findIndex((row) => row.highlighted)
  return rows.at(Math.min(Math.max(index + by, 0), rows.length - 1))?.key ?? null
}
