import { describe, expect, it } from 'vitest'
import { heard } from '../testing/statusRegion.ts'
import { AZ_104, tagRecord, WRITING } from '../testing/tags.ts'
import { tagPickerKey } from '../timer/tagPicker.ts'
import { type Tag, tagsInUse } from '../timer/tags.ts'
import { ALL_TAGS, type TagFilter } from './filter.ts'
import { currentFilterPicker, type FilterPicker, type FilterPickerEvent, type FilterPickerStep, filterPickerStep, filterPickerView } from './filterPicker.ts'
import { filterView, STATS_WORDS } from './statsPage.ts'

// Spec 14, "Stats tag filter" (D-125, D-130 and its slice 14b note): the
// rows, the highlight, the keys, the "No tags match" line, the D-106 message,
// what a pick does and where focus goes. The page renders what these return;
// real keys, focus and the status region are checked in a headless browser.

const PORTFOLIO = tagRecord(4, 'Portfolio app')
const SC_300 = tagRecord(5, 'SC-300 study')
/** As the session log keeps them: in use, A–Z (AZ-104 study, Portfolio app, SC-300 study, Writing). */
const TAGS: readonly Tag[] = tagsInUse([WRITING, SC_300, AZ_104, PORTFOLIO], 'en')

const NO_TAG: TagFilter = { kind: 'none' }
const az: TagFilter = { kind: 'tag', tagId: AZ_104.id }

const OPEN: FilterPickerEvent = { type: 'open' }
const typed = (text: string): FilterPickerEvent => ({ type: 'text', text })
const DOWN: FilterPickerEvent = { type: 'move', by: 1 }
const UP: FilterPickerEvent = { type: 'move', by: -1 }
const ENTER: FilterPickerEvent = { type: 'enter' }

/** The page's filter view: `filter` chosen, the tags read (or null while they can't be), the last list read. */
function viewOf(filter: TagFilter = ALL_TAGS, tags: readonly Tag[] | null = TAGS, lastRead: readonly Tag[] | null = TAGS) {
  return filterView(filter, tags, lastRead)
}

/** Every step from a closed picker through `events`; the last one is what the page acts on. */
function steps(view: ReturnType<typeof viewOf>, ...events: FilterPickerEvent[]): FilterPickerStep[] {
  const result: FilterPickerStep[] = []
  let picker: FilterPicker | null = null
  for (const event of events) {
    const next = filterPickerStep(picker, event, view)
    result.push(next)
    picker = next.picker
  }
  return result
}

function last(view: ReturnType<typeof viewOf>, ...events: FilterPickerEvent[]): FilterPickerStep {
  const all = steps(view, ...events)
  return all[all.length - 1]
}

/** The open picker after `events`, as shown. */
function shownAfter(view: ReturnType<typeof viewOf>, ...events: FilterPickerEvent[]) {
  const { picker } = last(view, ...events)
  if (picker === null) {
    throw new Error('Expected the picker to be open.')
  }
  return filterPickerView(picker, view)
}

const labels = (shown: ReturnType<typeof shownAfter>) => shown.rows.map((row) => row.label)

describe('opening the filter’s picker (D-130)', () => {
  it('lists All tags, the tags A–Z and No tag, with focus in the field', () => {
    const view = viewOf()
    const step = last(view, OPEN)
    expect(step.focus).toBe('field')
    expect(step.command).toBeNull()
    expect(labels(shownAfter(view, OPEN))).toEqual(['All tags', 'AZ-104 study', 'Portfolio app', 'SC-300 study', 'Writing', 'No tag'])
  })

  it('starts the highlight on the current choice, which carries the check', () => {
    for (const [filter, key] of [
      [ALL_TAGS, 'all'],
      [az, AZ_104.id],
      [NO_TAG, 'none'],
    ] as const) {
      const shown = shownAfter(viewOf(filter), OPEN)
      expect(shown.highlight).toBe(key)
      expect(shown.rows.filter((row) => row.current).map((row) => row.key)).toEqual([key])
      expect(shown.rows.filter((row) => row.highlighted).map((row) => row.key)).toEqual([key])
    }
  })

  it('has no Create row, ever (D-130)', () => {
    const view = viewOf()
    for (const text of ['', 'AZ', 'Spanish', 'az-104 study', 'zzz', 'W'.repeat(25)]) {
      expect(shownAfter(view, OPEN, typed(text)).rows.map((row) => row.kind)).not.toContain('create')
    }
  })

  it('a press on the pill while it is open does nothing more (the press outside has closed it)', () => {
    const view = viewOf()
    const [, again] = steps(view, OPEN, OPEN)
    expect(again).toMatchObject({ command: null, focus: null })
    expect(again.picker).not.toBeNull()
  })
})

describe('the keys and typing (D-130, as the timer’s picker, D-101, D-107)', () => {
  it('Up and Down move the highlight and stop at the ends', () => {
    const view = viewOf()
    expect(shownAfter(view, OPEN, UP).highlight).toBe('all')
    expect(shownAfter(view, OPEN, DOWN, DOWN).highlight).toBe(PORTFOLIO.id)
    expect(shownAfter(view, OPEN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN).highlight).toBe('none')
    expect(shownAfter(view, OPEN, DOWN, UP, UP, UP).highlight).toBe('all')
  })

  it('reads the keys as the timer’s picker does: Up, Down, Enter, Esc, Tab; every other key is the field’s', () => {
    expect(tagPickerKey({ key: 'ArrowDown', isComposing: false })).toEqual(DOWN)
    expect(tagPickerKey({ key: 'ArrowUp', isComposing: false })).toEqual(UP)
    expect(tagPickerKey({ key: 'Enter', isComposing: false })).toEqual(ENTER)
    expect(tagPickerKey({ key: 'Escape', isComposing: false })).toEqual({ type: 'close', how: 'escape' })
    expect(tagPickerKey({ key: 'Tab', isComposing: false })).toEqual({ type: 'close', how: 'tab' })
    expect(tagPickerKey({ key: 'a', isComposing: false })).toBeNull()
  })

  it('typing keeps the tags whose name contains the text, ignoring case, and hides All tags and No tag', () => {
    const view = viewOf()
    expect(labels(shownAfter(view, OPEN, typed('study')))).toEqual(['AZ-104 study', 'SC-300 study'])
    expect(labels(shownAfter(view, OPEN, typed('  PORT ')))).toEqual(['Portfolio app'])
    // "tag" is in "All tags" and "No tag", which still hide.
    expect(labels(shownAfter(view, OPEN, typed('tag')))).toEqual([])
  })

  it('while typing the highlight is on the first match; with the field emptied, back on the current choice', () => {
    const view = viewOf(NO_TAG)
    expect(shownAfter(view, OPEN, typed('study')).highlight).toBe(AZ_104.id)
    expect(shownAfter(view, OPEN, typed('study'), DOWN, DOWN).highlight).toBe(SC_300.id)
    expect(shownAfter(view, OPEN, typed('study'), typed('')).highlight).toBe('none')
  })
})

describe('text that matches no tag: "No tags match" (D-130, slice 14b note)', () => {
  it('shows one line in place of the list, not an option, and puts it in the status region', () => {
    const shown = shownAfter(viewOf(), OPEN, typed('zzz'))
    expect(shown.rows).toEqual([])
    expect(shown.highlight).toBeNull()
    expect(shown.noMatch).toBe('No tags match')
    expect(shown.noMatch).toBe(STATS_WORDS.noMatch)
    expect(shown.status).toBe('No tags match')
  })

  it('Enter does nothing then: no filter, the picker stays open, focus stays in the field', () => {
    const view = viewOf(az)
    const step = last(view, OPEN, typed('zzz'), ENTER)
    expect(step.command).toBeNull()
    expect(step.focus).toBeNull()
    expect(step.picker).toMatchObject({ text: 'zzz' })
  })

  it('is read when it appears, not again while it stays, and again when it comes back', () => {
    const view = viewOf()
    const said = ['q', 'qq', 'qqq', 'w', 'wq'].map((text) => shownAfter(view, OPEN, typed(text)))
    expect(said.map((shown) => shown.noMatch)).toEqual(['No tags match', 'No tags match', 'No tags match', null, 'No tags match'])
    expect(heard(said.map((shown) => ({ text: shown.status, count: shown.statusCount })))).toEqual(['No tags match', 'No tags match'])
  })

  it('says nothing with a match, or with nothing typed', () => {
    const view = viewOf()
    expect(shownAfter(view, OPEN)).toMatchObject({ noMatch: null, status: '' })
    expect(shownAfter(view, OPEN, typed('writ'))).toMatchObject({ noMatch: null, status: '' })
  })
})

describe('a pick (D-130)', () => {
  it('Enter picks the highlighted row: the filter changes at once, is announced, and focus returns to the pill', () => {
    const step = last(viewOf(), OPEN, DOWN, ENTER)
    expect(step).toEqual({ picker: null, command: { type: 'filter', filter: az, announcement: 'Showing AZ-104 study' }, focus: 'pill' })
  })

  it('a press on a row picks it', () => {
    expect(last(viewOf(az), OPEN, { type: 'pick', key: 'all' })).toEqual({
      picker: null,
      command: { type: 'filter', filter: ALL_TAGS, announcement: 'Showing all tags' },
      focus: 'pill',
    })
    expect(last(viewOf(), OPEN, { type: 'pick', key: 'none' }).command).toEqual({ type: 'filter', filter: NO_TAG, announcement: 'Showing sessions with no tag' })
    expect(last(viewOf(), OPEN, typed('writ'), ENTER).command).toEqual({
      type: 'filter',
      filter: { kind: 'tag', tagId: WRITING.id },
      announcement: 'Showing Writing',
    })
  })

  it('a press on a row typing has hidden does nothing', () => {
    const step = last(viewOf(), OPEN, typed('writ'), { type: 'pick', key: 'all' })
    expect(step.command).toBeNull()
    expect(step.picker).not.toBeNull()
  })

  it('picking the current filter again picks it again, and the page’s repeat-aware region reads it again', () => {
    const view = viewOf(az)
    const first = last(view, OPEN, ENTER)
    const second = last(view, OPEN, ENTER)
    expect(first.command).toEqual({ type: 'filter', filter: az, announcement: 'Showing AZ-104 study' })
    expect(second.command).toEqual(first.command)
    // The page counts its announcements (useStatusRegion), so the same words are said twice.
    expect(heard([{ text: 'Showing AZ-104 study', count: 1 }, { text: 'Showing AZ-104 study', count: 2 }])).toEqual(['Showing AZ-104 study', 'Showing AZ-104 study'])
  })
})

describe('closing with no change (D-130, as D-107)', () => {
  it('Esc, Tab and Shift+Tab close it and put focus on the pill; Esc never picks the highlighted row', () => {
    const view = viewOf()
    for (const how of ['escape', 'tab'] as const) {
      expect(last(view, OPEN, DOWN, DOWN, { type: 'close', how })).toEqual({ picker: null, command: null, focus: 'pill' })
    }
  })

  it('a press outside closes it and leaves focus where the press put it', () => {
    expect(last(viewOf(), OPEN, DOWN, { type: 'close', how: 'outside' })).toEqual({ picker: null, command: null, focus: null })
  })

  it('events on a closed picker do nothing', () => {
    for (const event of [typed('a'), DOWN, ENTER, { type: 'pick', key: 'all' } as const, { type: 'close', how: 'escape' } as const]) {
      expect(filterPickerStep(null, event, viewOf())).toEqual({ picker: null, command: null, focus: null })
    }
  })
})

describe("while the tags can't be read (D-106, D-130)", () => {
  /** The tags read once, then unreadable: the pill keeps its choice by the last list read. */
  const unreadable = (filter: TagFilter = az) => viewOf(filter, null, TAGS)

  it('the pill keeps its choice', () => {
    expect(unreadable()).toMatchObject({ filter: az, label: 'AZ-104 study', chosen: true, name: 'Filter by tag: AZ-104 study', tagsReadable: false })
  })

  it('the picker shows only "Tags can’t be read in this tab right now.", with focus on the picker itself', () => {
    const view = unreadable()
    const step = last(view, OPEN)
    expect(step.focus).toBe('picker')
    expect(filterPickerView(step.picker as FilterPicker, view)).toMatchObject({ unreadable: true, rows: [], highlight: null, noMatch: null, status: '' })
    expect(STATS_WORDS.tagsUnreadable).toBe("Tags can't be read in this tab right now.")
  })

  it('typing, the arrows, Enter and presses do nothing; Esc and Tab close it, focus to the pill', () => {
    const view = unreadable()
    const opened = last(view, OPEN).picker
    for (const event of [typed('a'), DOWN, ENTER, { type: 'pick', key: 'all' } as const]) {
      expect(filterPickerStep(opened, event, view)).toEqual({ picker: opened, command: null, focus: null })
    }
    expect(filterPickerStep(opened, { type: 'close', how: 'escape' }, view)).toEqual({ picker: null, command: null, focus: 'pill' })
    expect(filterPickerStep(opened, { type: 'close', how: 'tab' }, view)).toEqual({ picker: null, command: null, focus: 'pill' })
  })

  it('a picker open with its list closes when the tags stop being readable', () => {
    const opened = last(viewOf(az), OPEN, DOWN).picker
    expect(currentFilterPicker(opened, unreadable())).toBeNull()
    // And the next event finds it closed.
    expect(filterPickerStep(opened, ENTER, unreadable())).toEqual({ picker: null, command: null, focus: null })
  })

  it('one that opened with only the message stays open', () => {
    const opened = last(unreadable(), OPEN).picker
    expect(currentFilterPicker(opened, unreadable())).toBe(opened)
  })
})

describe('a change to the tags in another tab (D-130, as D-107)', () => {
  it('refreshes the open list', () => {
    const opened = last(viewOf(), OPEN).picker as FilterPicker
    const spanish = tagRecord(6, 'Spanish')
    const view = viewOf(ALL_TAGS, tagsInUse([...TAGS, spanish], 'en'))
    expect(labels(filterPickerView(currentFilterPicker(opened, view) as FilterPicker, view))).toEqual([
      'All tags',
      'AZ-104 study',
      'Portfolio app',
      'SC-300 study',
      'Spanish',
      'Writing',
      'No tag',
    ])
  })

  it('keeps the highlight on its row while that row stays, and moves it to the first row if its row went', () => {
    const onPortfolio = last(viewOf(), OPEN, DOWN, DOWN).picker as FilterPicker
    expect(onPortfolio.highlight).toBe(PORTFOLIO.id)
    const withoutAz = viewOf(ALL_TAGS, TAGS.filter((tag) => tag !== AZ_104))
    expect(currentFilterPicker(onPortfolio, withoutAz)).toBe(onPortfolio)
    const withoutPortfolio = viewOf(ALL_TAGS, TAGS.filter((tag) => tag !== PORTFOLIO))
    expect(currentFilterPicker(onPortfolio, withoutPortfolio)?.highlight).toBe('all')
  })

  it('while typing, the first remaining match', () => {
    const onSc = last(viewOf(), OPEN, typed('study'), DOWN).picker as FilterPicker
    expect(onSc.highlight).toBe(SC_300.id)
    const withoutSc = viewOf(ALL_TAGS, TAGS.filter((tag) => tag !== SC_300))
    expect(currentFilterPicker(onSc, withoutSc)?.highlight).toBe(AZ_104.id)
  })

  it('a chosen tag deleted elsewhere: the view puts the filter back to All tags, and nothing is picked or announced', () => {
    const opened = last(viewOf(az), OPEN).picker as FilterPicker
    const view = viewOf(az, TAGS.filter((tag) => tag !== AZ_104))
    expect(view).toMatchObject({ filter: ALL_TAGS, label: 'All tags', chosen: false })
    const now = currentFilterPicker(opened, view) as FilterPicker
    expect(now.highlight).toBe('all')
    expect(filterPickerView(now, view).rows.filter((row) => row.current).map((row) => row.key)).toEqual(['all'])
  })
})
