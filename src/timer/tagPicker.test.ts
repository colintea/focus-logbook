import { describe, expect, it } from 'vitest'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { AZ_104, tagId, tagRecord, WRITING } from '../testing/tags.ts'
import { TIMER_ERRORS } from './timer.ts'
import {
  chosenAnnouncement,
  chosenTagName,
  CREATE_KEY,
  createLabel,
  currentRowName,
  currentTagPicker,
  mostRows,
  NO_TAG_KEY,
  runTagChoice,
  TAG_PICKER_WORDS,
  type TagPicker,
  type TagPickerContext,
  type TagPickerEvent,
  type TagPickerStep,
  tagPickerKey,
  tagPickerOnTimerChange,
  tagPickerStep,
  tagPickerView,
  tagPill,
} from './tagPicker.ts'
import { MAX_TAGS, type Tag, TAG_WORDS, tagsInUse } from './tags.ts'
import { createTimerStore } from './timerStore.ts'

// Spec 14, "Tags" (D-101, D-106, D-107, D-186): the pill, the rows, the
// highlight, the keys, adding a tag, the D-106 message, and what closes the
// picker, on the card and in a finished session. The screen renders what these
// return; focus moves and real keys are checked in a headless browser. The
// numbers are slice R8b's checks.

const PORTFOLIO = tagRecord(4, 'Portfolio app')
const SC_300 = tagRecord(5, 'SC-300 study')
/** As the session log keeps them: in use, A–Z (AZ-104 study, Portfolio app, SC-300 study, Writing). */
const TAGS: readonly Tag[] = tagsInUse([WRITING, SC_300, AZ_104, PORTFOLIO], 'en')

/** 30 tags in use, A–Z: tag 01 to tag 30. */
const THIRTY: readonly Tag[] = tagsInUse(
  Array.from({ length: MAX_TAGS }, (_, index) => tagRecord(index + 10, `tag ${String(index + 1).padStart(2, '0')}`)),
  'en',
)

function context(more: Partial<TagPickerContext> = {}): TagPickerContext {
  return { tags: TAGS, chosen: null, mode: 'focus', ...more }
}

/** The same in a finished session's row, with this tag: no state of the timer matters there (D-186). */
const inRow = (chosen: string | null, more: Partial<TagPickerContext> = {}): TagPickerContext => context({ chosen, mode: null, ...more })

const OPEN: TagPickerEvent = { type: 'open', session: 1 }
const typed = (text: string): TagPickerEvent => ({ type: 'text', text })
const DOWN: TagPickerEvent = { type: 'move', by: 1 }
const UP: TagPickerEvent = { type: 'move', by: -1 }
const ENTER: TagPickerEvent = { type: 'enter' }

/** Every step from a closed picker through `events`; the last one is what the screen acts on. */
function steps(on: TagPickerContext, ...events: TagPickerEvent[]): TagPickerStep[] {
  const result: TagPickerStep[] = []
  let picker: TagPicker | null = null
  for (const event of events) {
    const next = tagPickerStep(picker, event, on)
    result.push(next)
    picker = next.picker
  }
  return result
}

/** The last step after `events`, from closed. */
function lastStep(on: TagPickerContext, ...events: TagPickerEvent[]): TagPickerStep {
  const all = steps(on, ...events)
  const last = all.at(-1)
  if (last === undefined) {
    throw new Error('No events.')
  }
  return last
}

/** The open picker after `events`, from closed. */
function pickerAfter(on: TagPickerContext, ...events: TagPickerEvent[]): TagPicker {
  const { picker } = lastStep(on, ...events)
  expect(picker).not.toBeNull()
  return picker as TagPicker
}

/** Each row as the eye reads it: its label, "✓" on the current one, and "›" on the highlighted one. */
function rowsAfter(on: TagPickerContext, ...events: TagPickerEvent[]): string[] {
  return tagPickerView(pickerAfter(on, ...events), on).rows.map(
    (row) => `${row.highlighted ? '› ' : ''}${row.label}${row.current ? ' ✓' : ''}`,
  )
}

describe('the words of the pill and the picker (D-101, D-106, D-107)', () => {
  it('are word for word', () => {
    expect(TAG_PICKER_WORDS).toEqual({
      addTag: 'Add a tag',
      unknownTag: 'Tag',
      dialog: 'Tag',
      field: 'Find or add a tag',
      list: 'Tags',
      noTag: 'No tag',
      current: 'current',
      unreadable: "Tags can't be changed right now.",
    })
    expect(chosenAnnouncement('AZ-104 study')).toBe('AZ-104 study chosen')
    expect(chosenAnnouncement(null)).toBe('No tag chosen')
    // The current row's name: screen readers get the current choice too, not only the eye's check.
    expect(currentRowName('AZ-104 study')).toBe('AZ-104 study, current')
    expect(currentRowName('No tag')).toBe('No tag, current')
  })
})

describe('the pill (D-101, D-106, D-108)', () => {
  it('with no tag: "Add a tag", named "Add a tag", the words it shows (D-108)', () => {
    expect(tagPill(null)).toEqual({ chosen: false, text: 'Add a tag', name: 'Add a tag' })
  })

  it('with a tag: its name, named "Tag: AZ-104 study. Change tag"', () => {
    expect(tagPill('AZ-104 study')).toEqual({ chosen: true, text: 'AZ-104 study', name: 'Tag: AZ-104 study. Change tag' })
  })

  // WCAG 2.5.3, Label in Name: a speech-control user says what they see ("click Add a tag"), so the
  // name contains the visible words in every state, whatever the wording becomes later.
  it.each([
    ['no tag', null],
    ['a tag', 'AZ-104 study'],
    ['a tag whose name was never read (D-106)', chosenTagName(AZ_104.id, null, null)],
    ['a 24-character tag', 'Portfolio app, version 2'],
  ])('its accessible name contains the words it shows: %s', (_, name) => {
    const pill = tagPill(name)
    expect(pill.text).not.toBe('')
    expect(pill.name.toLowerCase()).toContain(pill.text.toLowerCase())
  })

  it('names the chosen tag from the tags in use; null for no tag', () => {
    expect(chosenTagName(AZ_104.id, TAGS, TAGS)).toBe('AZ-104 study')
    expect(chosenTagName(null, TAGS, TAGS)).toBeNull()
    // While the tags can be read, they are what names it, not the last list read.
    expect(chosenTagName(AZ_104.id, [{ ...AZ_104, name: 'AZ-104 exam' }], TAGS)).toBe('AZ-104 exam')
  })

  it('while the tags can’t be read, keeps the name from the last list read; a tag never read shows as "Tag" (D-106)', () => {
    expect(chosenTagName(AZ_104.id, null, TAGS)).toBe('AZ-104 study')
    expect(tagPill(chosenTagName(AZ_104.id, null, TAGS)).text).toBe('AZ-104 study')
    expect(chosenTagName(AZ_104.id, null, null)).toBe('Tag')
    expect(chosenTagName(AZ_104.id, null, [WRITING])).toBe('Tag')
    expect(tagPill(chosenTagName(AZ_104.id, null, null))).toEqual({ chosen: true, text: 'Tag', name: 'Tag: Tag. Change tag' })
    expect(chosenTagName(null, null, null)).toBeNull()
  })
})

describe('the rows (D-101, D-186)', () => {
  it('with nothing typed: the tags A–Z with a check on the current one, then "No tag"; without a tag to take off, only the tags (L1)', () => {
    expect(rowsAfter(context(), OPEN)).toEqual(['AZ-104 study', 'Portfolio app', 'SC-300 study', 'Writing'])
    expect(rowsAfter(context({ chosen: SC_300.id }), OPEN)).toEqual([
      'AZ-104 study',
      'Portfolio app',
      'SC-300 study ✓',
      'Writing',
      'No tag',
    ])
    // It is the same in a finished session.
    expect(rowsAfter(inRow(null), OPEN)).toEqual(rowsAfter(context(), OPEN))
    expect(rowsAfter(inRow(SC_300.id), OPEN)).toEqual(rowsAfter(context({ chosen: SC_300.id }), OPEN))
  })

  it('a session whose tag was deleted has no tag to take off (L1)', () => {
    expect(rowsAfter(inRow(tagId(99)), OPEN)).toEqual(['AZ-104 study', 'Portfolio app', 'SC-300 study', 'Writing'])
  })

  it('with nothing typed, tucked tags don’t show, all but the current one (L1)', () => {
    const tucked = new Set([AZ_104.id, SC_300.id])
    const isTucked = (id: string): boolean => tucked.has(id)
    expect(rowsAfter(context({ isTucked }), OPEN)).toEqual(['Portfolio app', 'Writing'])
    expect(rowsAfter(inRow(SC_300.id, { isTucked }), OPEN)).toEqual(['Portfolio app', 'SC-300 study ✓', 'Writing', 'No tag'])
    // With all of them tucked away there is only the field, and no row to say anything about.
    const all = context({ isTucked: () => true })
    expect(tagPickerView(pickerAfter(all, OPEN), all)).toMatchObject({ rows: [], highlight: null, status: '' })
  })

  it('typing finds tucked tags too (L3)', () => {
    expect(rowsAfter(context({ isTucked: () => true }), OPEN, typed('study'))).toEqual(['› AZ-104 study', 'SC-300 study', 'Add "study"'])
  })

  it('with no tags yet: nothing but the field, and what you type can be added (L1, L3)', () => {
    expect(rowsAfter(context({ tags: [] }), OPEN)).toEqual([])
    expect(rowsAfter(context({ tags: [] }), OPEN, typed('Piano'))).toEqual(['› Add "Piano"'])
  })

  it('typing filters to the tags whose name contains the text, ignoring case; "No tag" hides (L3)', () => {
    expect(rowsAfter(context(), OPEN, typed('study'))).toEqual(['› AZ-104 study', 'SC-300 study', 'Add "study"'])
    expect(rowsAfter(context(), OPEN, typed('STUDY'))).toEqual(['› AZ-104 study', 'SC-300 study', 'Add "STUDY"'])
    expect(rowsAfter(context({ chosen: WRITING.id }), OPEN, typed('o'))).toEqual(['› Portfolio app', 'Add "o"'])
  })

  it('Add appears only when no tag has exactly that name, ignoring case: "az-104 STUDY" finds AZ-104 study and offers no Add (L3)', () => {
    expect(rowsAfter(context(), OPEN, typed('az-104 STUDY'))).toEqual(['› AZ-104 study'])
    expect(rowsAfter(context(), OPEN, typed('writing'))).toEqual(['› Writing'])
    expect(rowsAfter(context(), OPEN, typed('Writ'))).toEqual(['› Writing', 'Add "Writ"'])
  })

  it('compares names the way names.ts does: spaces at the ends and the Unicode form don’t count (L3)', () => {
    expect(rowsAfter(context(), OPEN, typed('  Writing  '))).toEqual(['› Writing'])
    // "Café" typed with a combining accent matches "Café" stored with a single character.
    const cafe = tagRecord(6, 'Caf\u00e9')
    expect(rowsAfter(context({ tags: [cafe] }), OPEN, typed('Cafe\u0301'))).toEqual(['› Caf\u00e9'])
    expect(rowsAfter(context({ tags: [cafe] }), OPEN, typed('cafe'))).toEqual(['› Add "cafe"'])
  })

  it('names the tag to add without the spaces at its ends: Add "Spanish" (L3)', () => {
    expect(rowsAfter(context(), OPEN, typed('  Spanish '))).toEqual(['› Add "Spanish"'])
    expect(createLabel('  Spanish ')).toBe('Add "Spanish"')
  })

  it('only spaces typed counts as nothing typed: every tag, nothing highlighted, and no Add (L3, L6)', () => {
    expect(rowsAfter(context({ chosen: WRITING.id }), OPEN, typed('   '))).toEqual(['AZ-104 study', 'Portfolio app', 'SC-300 study', 'Writing ✓', 'No tag'])
  })

  it('the current choice keeps its check while filtering', () => {
    expect(rowsAfter(context({ chosen: SC_300.id }), OPEN, typed('study'))).toEqual(['› AZ-104 study', 'SC-300 study ✓', 'Add "study"'])
  })

  it('never has more rows than mostRows says, which the list keeps room for (P2)', () => {
    for (const tags of [[], [AZ_104], TAGS, THIRTY]) {
      for (const text of ['', 't', 'tag', 'study', 'zzz']) {
        for (const chosen of [null, tags.at(0)?.id ?? null]) {
          const on = inRow(chosen, { tags })
          expect(rowsAfter(on, OPEN, typed(text)).length).toBeLessThanOrEqual(mostRows(on))
        }
      }
    }
  })
})

describe('the order while typing (D-191)', () => {
  const [DESIGN, GARDEN, READING] = [tagRecord(21, 'Design'), tagRecord(22, 'Garden'), tagRecord(23, 'Reading')]
  const four = context({ tags: tagsInUse([WRITING, READING, GARDEN, DESIGN], 'en') })

  it('the tags that start with the text come first, then the others that contain it, both A–Z, and Add stays last', () => {
    expect(rowsAfter(four, OPEN, typed('g'))).toEqual(['› Garden', 'Design', 'Reading', 'Writing', 'Add "g"'])
    expect(rowsAfter(context({ tags: tagsInUse([tagRecord(31, 'Rust'), tagRecord(32, 'Art'), tagRecord(33, 'Reading'), tagRecord(34, 'Chores')], 'en') }), OPEN, typed('r'))).toEqual([
      '› Reading',
      'Rust',
      'Art',
      'Chores',
      'Add "r"',
    ])
  })

  it('the highlight is on the first of them, also when it was on another row, and Enter picks it', () => {
    expect(pickerAfter(four, OPEN, typed('g')).highlight).toBe(GARDEN.id)
    expect(pickerAfter(four, OPEN, typed('d'), typed('g')).highlight).toBe(GARDEN.id)
    expect(pickerAfter(four, OPEN, DOWN, typed('g')).highlight).toBe(GARDEN.id)
    expect(lastStep(four, OPEN, typed('g'), ENTER).command).toEqual({ type: 'choose', tagId: GARDEN.id, announcement: 'Garden chosen' })
  })

  it('"GAR", " gar" and "gar " start Garden: names are compared as they always are', () => {
    const both = context({ tags: tagsInUse([GARDEN, tagRecord(24, 'Cigars')], 'en') })
    for (const text of ['gar', 'GAR', ' gar', 'gar ']) {
      expect(rowsAfter(both, OPEN, typed(text)).slice(0, 2)).toEqual(['› Garden', 'Cigars'])
    }
    // An "é" typed as two characters starts a name stored with one.
    const cafes = context({ tags: tagsInUse([tagRecord(25, '\u00c9tude'), tagRecord(26, 'Caf\u00e9')], 'en') })
    expect(rowsAfter(cafes, OPEN, typed('e\u0301')).slice(0, 2)).toEqual(['› \u00c9tude', 'Caf\u00e9'])
  })

  it('the start is the start of the whole name: "app" finds "Wellspent app" among the others', () => {
    const apps = context({ tags: tagsInUse([tagRecord(27, 'Wellspent app'), tagRecord(28, 'Zapping'), tagRecord(29, 'Apples')], 'en') })
    expect(rowsAfter(apps, OPEN, typed('app'))).toEqual(['› Apples', 'Wellspent app', 'Zapping', 'Add "app"'])
    expect(rowsAfter(context({ tags: [tagRecord(27, 'Wellspent app')] }), OPEN, typed('app'))).toEqual(['› Wellspent app', 'Add "app"'])
  })

  it('a name that is exactly the text comes first', () => {
    const exact = context({ tags: tagsInUse([tagRecord(41, 'A study'), tagRecord(42, 'Study'), tagRecord(43, 'Study group')], 'en') })
    expect(rowsAfter(exact, OPEN, typed('study'))).toEqual(['› Study', 'Study group', 'A study'])
  })

  it('with nothing typed they are A–Z, as before', () => {
    expect(rowsAfter(four, OPEN)).toEqual(['Design', 'Garden', 'Reading', 'Writing'])
  })
})

describe('at 30 tags (L4)', () => {
  const atLimit = context({ tags: THIRTY, chosen: THIRTY[3].id })

  it('the limit shows only when nothing matches, as a line and not a row; Enter or a press there does nothing', () => {
    const picker = pickerAfter(atLimit, OPEN, typed('Spanish'))
    expect(tagPickerView(picker, atLimit)).toMatchObject({ rows: [], highlight: null, status: 'You can have up to 30 tags.' })
    for (const event of [ENTER, DOWN, UP, { type: 'pick', key: CREATE_KEY } as const]) {
      expect(tagPickerStep(picker, event, atLimit)).toEqual({ picker, command: null, focus: null })
    }
  })

  it('a name that is a tag, or part of one, still finds it, and nothing says the limit or offers to add', () => {
    for (const [text, rows] of [['tag 07', ['› tag 07']], ['g 2', THIRTY.slice(19, 29).map(({ name }, index) => (index === 0 ? `› ${name}` : name))]] as const) {
      expect(rowsAfter(atLimit, OPEN, typed(text))).toEqual(rows)
      expect(tagPickerView(pickerAfter(atLimit, OPEN, typed(text)), atLimit).status).toBe('')
    }
    expect(tagPickerView(pickerAfter(atLimit, OPEN), atLimit).status).toBe('')
  })

  it('with 29 tags one can be added again', () => {
    const on = context({ tags: THIRTY.slice(1) })
    expect(rowsAfter(on, OPEN, typed('Spanish'))).toEqual(['› Add "Spanish"'])
    expect(tagPickerView(pickerAfter(on, OPEN, typed('Spanish')), on).status).toBe('')
  })
})

describe('the field (L5)', () => {
  it('takes 24 characters and no more: a letter isn’t taken, a paste as far as it fits, like New tag', () => {
    const name24 = 'x'.repeat(24)
    expect(rowsAfter(context(), OPEN, typed(name24))).toEqual([`› Add "${name24}"`])
    expect(pickerAfter(context(), OPEN, typed(name24), typed(`${name24}y`)).text).toBe(name24)
    expect(pickerAfter(context(), OPEN, typed(`${name24}yz`)).text).toBe(name24)
    expect(lastStep(context(), OPEN, typed(`${name24}y`), ENTER).command).toEqual({ type: 'create', name: name24, session: 1 })
  })
})

describe('the highlight (D-107, D-186)', () => {
  it('nothing is highlighted when it opens, with a tag chosen or without one (L6)', () => {
    for (const on of [context(), context({ chosen: WRITING.id }), inRow(null), inRow(WRITING.id)]) {
      expect(pickerAfter(on, OPEN).highlight).toBeNull()
      expect(tagPickerView(pickerAfter(on, OPEN), on).rows.some((row) => row.highlighted)).toBe(false)
    }
  })

  it('while typing, is on the first match, or on Add when nothing matches; with the field emptied, on nothing again (L6)', () => {
    const on = context({ chosen: WRITING.id })
    // "SC-300 study" starts with it, "AZ-104 study" only contains it (D-191).
    expect(pickerAfter(on, OPEN, typed('s')).highlight).toBe(SC_300.id)
    expect(pickerAfter(on, OPEN, typed('study')).highlight).toBe(AZ_104.id)
    expect(pickerAfter(on, OPEN, typed('sc')).highlight).toBe(SC_300.id)
    expect(pickerAfter(on, OPEN, typed('Spanish')).highlight).toBe(CREATE_KEY)
    expect(pickerAfter(on, OPEN, typed('Spanish'), typed('')).highlight).toBeNull()
    expect(pickerAfter(on, OPEN, DOWN, typed('s'), typed('')).highlight).toBeNull()
  })

  it('the first Down goes to the row after the current tag, and Up to the one before it (L6)', () => {
    const on = context({ chosen: PORTFOLIO.id })
    expect(rowsAfter(on, OPEN, DOWN)).toEqual(['AZ-104 study', 'Portfolio app ✓', '› SC-300 study', 'Writing', 'No tag'])
    expect(rowsAfter(on, OPEN, UP)).toEqual(['› AZ-104 study', 'Portfolio app ✓', 'SC-300 study', 'Writing', 'No tag'])
    // The same after typing and emptying the field.
    expect(pickerAfter(on, OPEN, typed('w'), typed(''), DOWN).highlight).toBe(SC_300.id)
  })

  it('with no current tag, a deleted one included, both go to the first row (L6)', () => {
    for (const on of [context(), inRow(tagId(99))]) {
      for (const move of [DOWN, UP]) {
        expect(pickerAfter(on, OPEN, move).highlight).toBe(AZ_104.id)
      }
    }
  })

  it('Up and Down stop at the first and last rows (L6)', () => {
    const on = context({ chosen: AZ_104.id })
    expect(rowsAfter(on, OPEN, UP)).toEqual(['› AZ-104 study ✓', 'Portfolio app', 'SC-300 study', 'Writing', 'No tag'])
    expect(rowsAfter(on, OPEN, DOWN, UP, UP, UP)).toEqual(['› AZ-104 study ✓', 'Portfolio app', 'SC-300 study', 'Writing', 'No tag'])
    expect(rowsAfter(on, OPEN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN)).toEqual(['AZ-104 study ✓', 'Portfolio app', 'SC-300 study', 'Writing', '› No tag'])
    expect(rowsAfter(on, OPEN, typed('study'), DOWN, DOWN, DOWN)).toEqual(['AZ-104 study ✓', 'SC-300 study', '› Add "study"'])
  })

  it('Up and Down with no rows do nothing', () => {
    const on = context({ tags: [] })
    expect(lastStep(on, OPEN, DOWN)).toMatchObject({ picker: { highlight: null }, command: null, focus: null })
  })

  it('a change from another tab refreshes the list; if the highlighted row has gone, the highlight moves to the first row', () => {
    const before = context({ chosen: null })
    const picker = pickerAfter(before, OPEN, DOWN, DOWN, DOWN) // on SC-300 study
    expect(picker.highlight).toBe(SC_300.id)

    // Another tab renamed Writing: the list follows, the highlight stays.
    const renamed = context({ tags: tagsInUse([AZ_104, PORTFOLIO, SC_300, { ...WRITING, name: 'Blog' }], 'en') })
    expect(currentTagPicker(picker, renamed)).toBe(picker)
    expect(tagPickerView(picker, renamed).rows.map((row) => row.label)).toEqual(['AZ-104 study', 'Blog', 'Portfolio app', 'SC-300 study'])

    // Another tab deleted SC-300 study: the highlight moves to the first row.
    const deleted = context({ tags: tagsInUse([AZ_104, PORTFOLIO, WRITING], 'en') })
    expect(currentTagPicker(picker, deleted)?.highlight).toBe(AZ_104.id)
    expect(tagPickerView(picker, deleted).rows.find((row) => row.highlighted)?.label).toBe('AZ-104 study')

    // While typing, the first row is the first match left.
    const typing = pickerAfter(before, OPEN, typed('study'), DOWN) // on SC-300 study
    expect(currentTagPicker(typing, deleted)?.highlight).toBe(AZ_104.id)

    // With nothing highlighted, a change highlights nothing (L6).
    const opened = pickerAfter(before, OPEN)
    expect(currentTagPicker(opened, deleted)).toBe(opened)
  })

  it('a new tag from another tab with the typed name replaces the row that adds it, and the highlight moves to it', () => {
    const picker = pickerAfter(context(), OPEN, typed('Spanish'))
    const spanish = tagRecord(7, 'Spanish')
    const added = context({ tags: tagsInUse([...TAGS, spanish], 'en') })
    expect(tagPickerView(picker, added).rows.map((row) => row.label)).toEqual(['Spanish'])
    expect(currentTagPicker(picker, added)?.highlight).toBe(spanish.id)
  })
})

describe('the keys (D-101, D-107)', () => {
  it('Up and Down move, Enter picks, Esc, Tab and Shift+Tab close; every other key is the field’s', () => {
    const key = (name: string, isComposing = false) => tagPickerKey({ key: name, isComposing })
    expect(key('ArrowDown')).toEqual(DOWN)
    expect(key('ArrowUp')).toEqual(UP)
    expect(key('Enter')).toEqual(ENTER)
    expect(key('Escape')).toEqual({ type: 'close', how: 'escape' })
    // Shift+Tab is "Tab" with Shift held: the same close.
    expect(key('Tab')).toEqual({ type: 'close', how: 'tab' })
    for (const other of ['a', 'T', ' ', 'Home', 'End', 'Backspace', 'ArrowLeft']) {
      expect(key(other)).toBeNull()
    }
    // An Enter still held down from opening the list picks nothing; a held arrow key goes on.
    expect(tagPickerKey({ key: 'Enter', isComposing: false, repeat: true })).toBeNull()
    expect(tagPickerKey({ key: 'ArrowDown', isComposing: false, repeat: true })).toEqual({ type: 'move', by: 1 })
    // While an input method composes text, Enter and Esc are its own.
    expect(key('Enter', true)).toBeNull()
    expect(key('Escape', true)).toBeNull()
  })

  it('Enter picks the highlighted tag: it is chosen and announced, the picker closes, and focus goes to Start/Pause', () => {
    expect(lastStep(context(), OPEN, DOWN, ENTER)).toEqual({
      picker: null,
      command: { type: 'choose', tagId: AZ_104.id, announcement: 'AZ-104 study chosen' },
      focus: 'primary',
    })
    expect(lastStep(context(), OPEN, typed('writ'), ENTER).command).toEqual({
      type: 'choose',
      tagId: WRITING.id,
      announcement: 'Writing chosen',
    })
  })

  it('Enter with nothing typed and no arrow key pressed closes the list and changes nothing; focus goes where a pick puts it (L7)', () => {
    for (const on of [context(), context({ chosen: WRITING.id }), context({ tags: [] })]) {
      expect(lastStep(on, OPEN, ENTER)).toEqual({ picker: null, command: null, focus: 'primary' })
      expect(lastStep(on, OPEN, typed('writ'), typed(''), ENTER)).toEqual({ picker: null, command: null, focus: 'primary' })
    }
    expect(lastStep(inRow(WRITING.id), OPEN, ENTER)).toEqual({ picker: null, command: null, focus: 'pill' })
  })

  it('Enter on "No tag" clears the choice: "No tag chosen"', () => {
    expect(lastStep(context({ chosen: WRITING.id }), OPEN, DOWN, ENTER)).toEqual({
      picker: null,
      command: { type: 'choose', tagId: null, announcement: 'No tag chosen' },
      focus: 'primary',
    })
  })

  it('a pick of the current tag chooses it again, so it is read out: nothing changes, and focus still goes to Start/Pause (L9)', () => {
    expect(lastStep(context({ chosen: WRITING.id }), OPEN, typed('writing'), ENTER)).toEqual({
      picker: null,
      command: { type: 'choose', tagId: WRITING.id, announcement: 'Writing chosen' },
      focus: 'primary',
    })
  })

  it('a press on a row picks it, wherever the highlight is', () => {
    expect(lastStep(context(), OPEN, { type: 'pick', key: PORTFOLIO.id })).toEqual({
      picker: null,
      command: { type: 'choose', tagId: PORTFOLIO.id, announcement: 'Portfolio app chosen' },
      focus: 'primary',
    })
    // A row that isn't shown does nothing.
    expect(lastStep(context(), OPEN, typed('study'), { type: 'pick', key: WRITING.id }).command).toBeNull()
  })

  it('Esc closes with no change and puts focus back on the pill', () => {
    expect(lastStep(context(), OPEN, DOWN, typed('Spanish'), { type: 'close', how: 'escape' })).toEqual({
      picker: null,
      command: null,
      focus: 'pill',
    })
  })

  it('Tab and Shift+Tab close with no change, never picking the highlighted row, and put focus back on the pill (D-107)', () => {
    for (const events of [[OPEN, DOWN], [OPEN, typed('writ')], [OPEN, typed('Spanish')]]) {
      expect(lastStep(context(), ...events, { type: 'close', how: 'tab' })).toEqual({ picker: null, command: null, focus: 'pill' })
    }
  })

  it('a press outside closes with no change, and focus stays where the press put it', () => {
    expect(lastStep(context(), OPEN, DOWN, { type: 'close', how: 'outside' })).toEqual({ picker: null, command: null, focus: null })
  })
})

describe('adding a tag (D-107, D-186)', () => {
  const SPANISH = tagRecord(7, 'Spanish')
  const creating = (on = context()) => pickerAfter(on, OPEN, typed(' Spanish '), ENTER)
  const FAILED: TagPickerEvent = { type: 'created', session: 1, result: { type: 'failed' } }

  it('Enter on Add asks for the tag, named without the spaces at its ends, and waits for the result', () => {
    const asked = lastStep(context(), OPEN, typed(' Spanish '), ENTER)
    expect(asked.command).toEqual({ type: 'create', name: 'Spanish', session: 1 })
    expect(asked.focus).toBeNull()
    expect(asked.picker).toMatchObject({ creating: true, highlight: CREATE_KEY })
    // Meanwhile keys and presses wait: nothing is asked twice.
    for (const event of [ENTER, DOWN, typed('x'), { type: 'pick', key: CREATE_KEY } as const]) {
      expect(tagPickerStep(asked.picker, event, context())).toEqual({ picker: asked.picker, command: null, focus: null })
    }
  })

  it('once added, the tag is chosen and announced, the picker closes, and focus goes to Start/Pause', () => {
    expect(tagPickerStep(creating(), { type: 'created', session: 1, result: { type: 'applied', tag: SPANISH } }, context())).toEqual({
      picker: null,
      command: { type: 'choose', tagId: SPANISH.id, announcement: 'Spanish chosen' },
      focus: 'primary',
    })
  })

  it('a tag that can’t be added: the list stays with what you typed, and chooses nothing; the message at the bottom says why (L8)', () => {
    const failed = tagPickerStep(creating(), FAILED, context())
    expect(failed).toEqual({ picker: { session: 1, readable: true, text: ' Spanish ', highlight: CREATE_KEY, creating: false }, command: null, focus: null })
    // Nothing in the list says so: its row still offers the same.
    expect(tagPickerView(failed.picker as TagPicker, context())).toMatchObject({ rows: [{ key: CREATE_KEY, label: 'Add "Spanish"', highlighted: true }], status: '' })
  })

  it('then Enter tries again, and so it goes on; the next edit changes the row like any other (L8)', () => {
    let { picker } = tagPickerStep(creating(), FAILED, context())
    for (let time = 0; time < 2; time++) {
      const again = tagPickerStep(picker, ENTER, context())
      expect(again.command).toEqual({ type: 'create', name: 'Spanish', session: 1 })
      ;({ picker } = tagPickerStep(again.picker, FAILED, context()))
    }
    const edited = tagPickerStep(picker, typed('Spanish!'), context()).picker as TagPicker
    expect(tagPickerView(edited, context()).rows.map((row) => row.label)).toEqual(['Add "Spanish!"'])
  })

  it('refused because another tab added the 30th meanwhile: the list stays, and says the limit (L4, L8)', () => {
    const failed = tagPickerStep(creating(), FAILED, context({ tags: THIRTY }))
    expect(failed.command).toBeNull()
    expect(tagPickerView(failed.picker as TagPicker, context({ tags: THIRTY }))).toMatchObject({ text: ' Spanish ', rows: [], status: TAG_WORDS.tooMany })
  })

  it('a tag added after its picker closed is still chosen (the timer logic refuses it during a break), and focus is left alone', () => {
    const applied: TagPickerEvent = { type: 'created', session: 1, result: { type: 'applied', tag: SPANISH } }
    expect(tagPickerStep(null, applied, context())).toEqual({
      picker: null,
      command: { type: 'choose', tagId: SPANISH.id, announcement: 'Spanish chosen' },
      focus: null,
    })
    // Another opening of the picker is left as it is.
    const other = pickerAfter(context(), { type: 'open', session: 2 })
    expect(tagPickerStep(other, applied, context())).toMatchObject({ picker: other, focus: null, command: { type: 'choose' } })
    // A failure there has nothing to say.
    expect(tagPickerStep(other, { type: 'created', session: 1, result: { type: 'failed' } }, context())).toEqual({
      picker: other,
      command: null,
      focus: null,
    })
  })
})

describe('while the tags can’t be read (D-106)', () => {
  const unreadable = context({ tags: null, chosen: AZ_104.id })

  it('the picker opens with only "Tags can’t be changed right now.": no field, no rows, focus on the picker', () => {
    const opened = lastStep(unreadable, OPEN)
    expect(opened.focus).toBe('picker')
    expect(opened.picker).toMatchObject({ readable: false })
    expect(tagPickerView(opened.picker as TagPicker, unreadable)).toMatchObject({ unreadable: true, rows: [], highlight: null, status: '' })
  })

  it('makes way for the field and the rows once they can be read, and closes like any list if they then can’t (R9)', () => {
    const now = currentTagPicker(pickerAfter(unreadable, OPEN), context()) as TagPicker
    expect(now.readable).toBe(true)
    expect(tagPickerView(now, context())).toMatchObject({ unreadable: false, highlight: null })
    expect(currentTagPicker(now, unreadable)).toBeNull()
  })

  it('nothing in it can choose or create a tag; Esc, Tab or a press outside closes it', () => {
    const picker = pickerAfter(unreadable, OPEN)
    for (const event of [ENTER, DOWN, UP, typed('Writing'), { type: 'pick', key: WRITING.id } as const, { type: 'pick', key: NO_TAG_KEY } as const]) {
      expect(tagPickerStep(picker, event, unreadable)).toEqual({ picker, command: null, focus: null })
    }
    expect(tagPickerStep(picker, { type: 'close', how: 'escape' }, unreadable)).toEqual({ picker: null, command: null, focus: 'pill' })
    expect(tagPickerStep(picker, { type: 'close', how: 'tab' }, unreadable)).toEqual({ picker: null, command: null, focus: 'pill' })
    expect(tagPickerStep(picker, { type: 'close', how: 'outside' }, unreadable)).toEqual({ picker: null, command: null, focus: null })
  })

  it('a picker open with its list closes with no change when the tags stop being readable (the tab went out of date, D-101)', () => {
    const picker = pickerAfter(context(), OPEN, typed('writ'))
    expect(currentTagPicker(picker, unreadable)).toBeNull()
    expect(tagPickerStep(picker, ENTER, unreadable)).toEqual({ picker: null, command: null, focus: null })
  })
})

describe('when the picker can open, and what closes it (D-101, D-107)', () => {
  it('opens during focus, ready, running or paused, with focus in the field; never during a break', () => {
    expect(lastStep(context(), OPEN)).toMatchObject({ focus: 'field', command: null, picker: { readable: true, text: '', session: 1 } })
    for (const mode of ['short_break', 'long_break'] as const) {
      expect(lastStep(context({ mode }), OPEN)).toEqual({ picker: null, command: null, focus: null })
    }
  })

  it('opening it again while it is open changes nothing', () => {
    const picker = pickerAfter(context(), OPEN, DOWN)
    expect(tagPickerStep(picker, { type: 'open', session: 2 }, context())).toEqual({ picker, command: null, focus: null })
  })

  it('closes with no change when a run ends by itself: a session reaching zero (a break comes) or auto-ending', () => {
    const picker = pickerAfter(context(), OPEN, typed('writ'))
    // Reaching zero: the break is offered.
    expect(tagPickerOnTimerChange(picker, { status: 'running' }, { mode: 'short_break', status: 'idle' })).toBeNull()
    // Auto-ended after 60 minutes paused: a fresh focus timer, no break (D-65).
    expect(tagPickerOnTimerChange(picker, { status: 'paused' }, { mode: 'focus', status: 'idle' })).toBeNull()
    // A break, however it came.
    expect(currentTagPicker(picker, context({ mode: 'short_break' }))).toBeNull()
  })

  it('stays open while the session runs on, pauses or resumes', () => {
    const picker = pickerAfter(context(), OPEN)
    expect(tagPickerOnTimerChange(picker, { status: 'running' }, { mode: 'focus', status: 'running' })).toBe(picker)
    expect(tagPickerOnTimerChange(picker, { status: 'running' }, { mode: 'focus', status: 'paused' })).toBe(picker)
    expect(tagPickerOnTimerChange(picker, { status: 'idle' }, { mode: 'focus', status: 'idle' })).toBe(picker)
    expect(tagPickerOnTimerChange(null, { status: 'running' }, { mode: 'short_break', status: 'idle' })).toBeNull()
  })
})

describe('in a finished session (D-186)', () => {
  const on = inRow(WRITING.id)
  const SPANISH = tagRecord(7, 'Spanish')

  it('a pick, and a tag just added, put focus back on its tag, as Enter with nothing typed and Esc do (R2)', () => {
    expect(lastStep(on, OPEN, { type: 'pick', key: AZ_104.id })).toEqual({ picker: null, command: { type: 'choose', tagId: AZ_104.id, announcement: 'AZ-104 study chosen' }, focus: 'pill' })
    expect(lastStep(on, OPEN, typed('Spanish'), ENTER, { type: 'created', session: 1, result: { type: 'applied', tag: SPANISH } }).focus).toBe('pill')
    expect(lastStep(on, OPEN, ENTER).focus).toBe('pill')
    expect(lastStep(on, OPEN, { type: 'close', how: 'escape' }).focus).toBe('pill')
  })

  it('no state of the timer closes it: its context has none (R5)', () => {
    const opened = lastStep(on, OPEN)
    expect(opened).toMatchObject({ focus: 'field', picker: { readable: true } })
    expect(currentTagPicker(opened.picker, on)).toBe(opened.picker)
  })

  it('closes when the tags can’t be read any more, and opened then it says so (R9)', () => {
    expect(currentTagPicker(pickerAfter(on, OPEN, typed('w')), inRow(WRITING.id, { tags: null }))).toBeNull()
    expect(lastStep(inRow(WRITING.id, { tags: null }), OPEN)).toMatchObject({ focus: 'picker', picker: { readable: false } })
  })
})

describe('runTagChoice: a choice on the timer, announced (D-107)', () => {
  const T0 = Date.parse('2026-12-10T14:00:00Z')

  function loadedStore() {
    const clock = { now: T0 }
    const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
    store.setTagsInUse(TAGS)
    store.load(null, ONLY_POMODORO)
    return { store, clock }
  }

  it('chooses the tag and announces "AZ-104 study chosen" through the timer’s status region', () => {
    const { store } = loadedStore()
    expect(runTagChoice(store, { type: 'choose', tagId: AZ_104.id, announcement: chosenAnnouncement('AZ-104 study') })).toBeNull()
    expect(store.getSnapshot().state.tagId).toBe(AZ_104.id)
    expect(store.getSnapshot().announcement).toBe('AZ-104 study chosen')
  })

  it('"No tag chosen" after clearing it', () => {
    const { store } = loadedStore()
    store.setTag(WRITING.id)
    expect(runTagChoice(store, { type: 'choose', tagId: null, announcement: chosenAnnouncement(null) })).toBeNull()
    expect(store.getSnapshot()).toMatchObject({ state: { tagId: null }, announcement: 'No tag chosen' })
  })

  it('works before and during a session', () => {
    const { store, clock } = loadedStore()
    store.act('start')
    clock.now += 5 * 60_000
    expect(runTagChoice(store, { type: 'choose', tagId: WRITING.id, announcement: 'Writing chosen' })).toBeNull()
    store.act('pause')
    expect(runTagChoice(store, { type: 'choose', tagId: AZ_104.id, announcement: 'AZ-104 study chosen' })).toBeNull()
    expect(store.getSnapshot()).toMatchObject({ state: { tagId: AZ_104.id }, view: { status: 'paused' } })
  })

  it('during a break the timer refuses it, says why, and nothing is chosen', () => {
    const { store, clock } = loadedStore()
    store.act('start')
    clock.now += 25 * 60_000
    store.tick()
    expect(store.getSnapshot().view.mode).toBe('short_break')
    expect(runTagChoice(store, { type: 'choose', tagId: WRITING.id, announcement: 'Writing chosen' })).toBe(TIMER_ERRORS.tagOnBreak)
    expect(store.getSnapshot()).toMatchObject({ state: { tagId: null }, announcement: TIMER_ERRORS.tagOnBreak })
  })
})
