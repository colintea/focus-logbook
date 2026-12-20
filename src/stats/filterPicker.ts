/**
 * The Stats tag filter's picker (spec 5; D-125, D-130): which rows it lists,
 * where the highlight is, what each key and press does, what is read out and
 * where keyboard focus goes. It is the timer's tag picker (timer/tagPicker.ts)
 * without the Create row: the two share their list rules (timer/pickerList.ts)
 * and their markup (pages/TagPicker.tsx), and differ in their rows, words and
 * what a pick does. A pick here changes the page's filter, is announced and
 * returns focus to the pill, since this page has no timer.
 *
 * A pure reducer, like the timer's (D-69): each user event gives the picker's
 * next state, the filter to show, if any, and where focus goes.
 */

import { trimName } from '../timer/names.ts'
import { highlightIn, movedHighlight, type PickerListEvent, pickerRows } from '../timer/pickerList.ts'
import type { TagFilter } from './filter.ts'
import { filterAnnouncement, type FilterOption, type FilterView, STATS_WORDS } from './statsPage.ts'

/** The picker while it is open. */
export interface FilterPicker {
  /**
   * It opened while the tags could be read, with its field and list; it
   * closes if they stop being readable. False: it opened with only the
   * D-106 message.
   */
  readonly readable: boolean
  /** The field as typed. */
  readonly text: string
  /** The highlighted row's key: 'all', a tag's ID, or 'none' (FilterOption.key). */
  readonly highlight: string
}

export type FilterPickerRowKind = 'all' | 'tag' | 'none'

/** One row: All tags, a tag in use, or No tag. */
export interface FilterPickerRow {
  readonly key: string
  readonly kind: FilterPickerRowKind
  readonly label: string
  /** The current choice: the check, and ", current" in its name. */
  readonly current: boolean
  /** The keyboard's row (aria-activedescendant), tinted. */
  readonly highlighted: boolean
}

/** What the open picker shows. */
export interface FilterPickerView {
  /** The tags can't be read: only STATS_WORDS.tagsUnreadable, no field and no list (D-106, D-130). */
  readonly unreadable: boolean
  readonly text: string
  readonly rows: readonly FilterPickerRow[]
  /** The highlighted row's key, or null with no rows. */
  readonly highlight: string | null
  /** "No tags match" in place of the list, when the typed text matches no tag; null otherwise (D-130). */
  readonly noMatch: string | null
  /** What the picker's polite status region holds: the no-match line while it shows, so it is read out (D-130). */
  readonly status: string
  /** Its count: the line is read when it appears, not again while it stays. */
  readonly statusCount: number
}

export type FilterPickerEvent =
  /** A press on the pill. */
  | { readonly type: 'open' }
  /** The field and the list (pickerList.ts); the keys as the timer's picker reads them (tagPickerKey). */
  | PickerListEvent

/** Show the stats for this filter, and say so (D-130): "Showing AZ-104 study". */
export interface FilterPickerCommand {
  readonly type: 'filter'
  readonly filter: TagFilter
  readonly announcement: string
}

/**
 * Where keyboard focus goes (D-130): the field when the picker opens (the
 * picker itself when it shows only the D-106 message), and the pill after a
 * pick, Esc, Tab or Shift+Tab. After a press outside it stays where the
 * press put it.
 */
export type FilterPickerFocus = 'field' | 'picker' | 'pill'

export interface FilterPickerStep {
  readonly picker: FilterPicker | null
  readonly command: FilterPickerCommand | null
  readonly focus: FilterPickerFocus | null
}

function step(picker: FilterPicker | null, command: FilterPickerCommand | null = null, focus: FilterPickerFocus | null = null): FilterPickerStep {
  return { picker, command, focus }
}

const rowOf = (option: FilterOption): Omit<FilterPickerRow, 'highlighted'> => ({
  key: option.key,
  kind: option.filter.kind,
  label: option.label,
  current: option.current,
})

/**
 * The rows, before the highlight (D-130): with nothing typed, All tags, the
 * tags A–Z and No tag; while typing, only the tags whose name contains the
 * text, ignoring case, and never a Create row. None while the tags can't be
 * read (D-106).
 */
function rowsOf(text: string, view: FilterView): Omit<FilterPickerRow, 'highlighted'>[] {
  if (!view.tagsReadable) {
    return []
  }
  const options = view.options
  return pickerRows<FilterOption, Omit<FilterPickerRow, 'highlighted'>>(
    text,
    options.filter((option) => option.filter.kind === 'tag'),
    {
      nameOf: (option) => option.label,
      row: rowOf,
      first: options.filter((option) => option.filter.kind === 'all').map(rowOf),
      last: options.filter((option) => option.filter.kind === 'none').map(rowOf),
      createRow: null,
    },
  )
}

/** The row the highlight starts on with nothing typed: the current choice (D-107, D-130). */
function currentKey(view: FilterView): string {
  return view.options.find((option) => option.current)?.key ?? 'all'
}

/** What the open picker shows for the tags as they are now. */
export function filterPickerView(picker: FilterPicker, view: FilterView): FilterPickerView {
  const rows = rowsOf(picker.text, view)
  const highlight = highlightIn(rows, picker.highlight)
  const noMatch = view.tagsReadable && rows.length === 0 ? STATS_WORDS.noMatch : null
  return {
    unreadable: !view.tagsReadable,
    text: picker.text,
    rows: rows.map((row) => ({ ...row, highlighted: row.key === highlight })),
    highlight,
    noMatch,
    status: noMatch ?? '',
    statusCount: 0,
  }
}

/**
 * The picker as it stands now (D-130, as the timer's, D-107): closed if it
 * opened with the list and the tags can no longer be read; otherwise open,
 * its highlight moved to the first row if its row has gone (another tab
 * changed the tags).
 */
export function currentFilterPicker(picker: FilterPicker | null, view: FilterView): FilterPicker | null {
  if (picker === null || (picker.readable && !view.tagsReadable)) {
    return null
  }
  if (!view.tagsReadable) {
    return picker
  }
  const highlight = highlightIn(rowsOf(picker.text, view), picker.highlight)
  return highlight === null || highlight === picker.highlight ? picker : { ...picker, highlight }
}

/** A press, or Enter, on a row: the filter changes at once, is announced, and focus returns to the pill (D-130). */
function onRow(view: FilterView, key: string): FilterPickerStep {
  const option = view.options.find((candidate) => candidate.key === key)
  if (option === undefined) {
    return step(null)
  }
  return step(null, { type: 'filter', filter: option.filter, announcement: filterAnnouncement(option.filter, option.label) }, 'pill')
}

/**
 * The picker's next state after a user event, the filter to show and where
 * focus goes (D-130). `view` is the page's filterView for the tags as they
 * are now.
 */
export function filterPickerStep(previous: FilterPicker | null, event: FilterPickerEvent, view: FilterView): FilterPickerStep {
  const picker = currentFilterPicker(previous, view)

  if (event.type === 'open') {
    // A press on the pill while it is open closes it as a press outside, before this.
    if (picker !== null) {
      return step(picker)
    }
    const opened: FilterPicker = { readable: view.tagsReadable, text: '', highlight: currentKey(view) }
    return step(currentFilterPicker(opened, view), null, view.tagsReadable ? 'field' : 'picker')
  }
  if (picker === null) {
    return step(null)
  }
  if (event.type === 'close') {
    // No change. Esc, Tab and Shift+Tab put focus back on the pill; a press outside leaves it where it went.
    return step(null, null, event.how === 'outside' ? null : 'pill')
  }
  // Nothing to type or pick while the tags can't be read (D-106).
  const shown = filterPickerView(picker, view)
  if (shown.unreadable) {
    return step(picker)
  }
  switch (event.type) {
    case 'text': {
      // The highlight on the first match while typing; with the field emptied, back on the current choice.
      const rows = rowsOf(event.text, view)
      const highlight = rows.length === 0 || trimName(event.text) === '' ? currentKey(view) : rows[0].key
      return step({ ...picker, text: event.text, highlight: highlightIn(rows, highlight) ?? highlight })
    }
    case 'move': {
      const next = movedHighlight(shown.rows, event.by)
      return next === null ? step(picker) : step({ ...picker, highlight: next })
    }
    case 'enter': {
      // With "No tags match" there is no row, so Enter does nothing (D-130).
      return shown.highlight === null ? step(picker) : onRow(view, shown.highlight)
    }
    case 'pick': {
      return shown.rows.some((row) => row.key === event.key) ? onRow(view, event.key) : step(picker)
    }
  }
}
