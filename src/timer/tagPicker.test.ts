import { describe, expect, it } from 'vitest'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { heard } from '../testing/statusRegion.ts'
import { AZ_104, tagId, tagRecord, WRITING } from '../testing/tags.ts'
import { TIMER_ERRORS } from './timer.ts'
import {
  chosenAnnouncement,
  chosenTagName,
  CREATE_KEY,
  createLabel,
  currentRowName,
  currentTagPicker,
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

// Spec 14, "Tag picker" (D-101, D-105 to D-107): the pill, the rows, the
// highlight, the keys, every Create row state, the D-106 message, and what
// closes the picker. The screen renders what these return; focus moves and
// real keys are checked in a headless browser.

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
      tooltip: 'Pick a tag',
      tooltipWithKey: 'Pick a tag (T)',
      unknownTag: 'Tag',
      dialog: 'Choose a tag',
      field: 'Find or create a tag',
      list: 'Tags',
      noTag: 'No tag',
      current: 'current',
      unreadable: "Tags can't be changed in this tab right now.",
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

describe('the rows (D-101)', () => {
  it('with nothing typed: "No tag", then the tags A–Z, with a check on the current choice', () => {
    expect(rowsAfter(context(), OPEN)).toEqual(['› No tag ✓', 'AZ-104 study', 'Portfolio app', 'SC-300 study', 'Writing'])
    expect(rowsAfter(context({ chosen: SC_300.id }), OPEN)).toEqual([
      'No tag',
      'AZ-104 study',
      'Portfolio app',
      '› SC-300 study ✓',
      'Writing',
    ])
  })

  it('with no tags yet: "No tag" alone', () => {
    expect(rowsAfter(context({ tags: [] }), OPEN)).toEqual(['› No tag ✓'])
  })

  it('typing filters to the tags whose name contains the text, ignoring case; "No tag" hides', () => {
    expect(rowsAfter(context(), OPEN, typed('study'))).toEqual(['› AZ-104 study', 'SC-300 study', 'Create tag “study”'])
    expect(rowsAfter(context(), OPEN, typed('STUDY'))).toEqual(['› AZ-104 study', 'SC-300 study', 'Create tag “STUDY”'])
    expect(rowsAfter(context(), OPEN, typed('o'))).toEqual(['› Portfolio app', 'Create tag “o”'])
  })

  it('Create appears only when no tag has exactly that name, ignoring case: "az-104 STUDY" finds AZ-104 study and offers no Create', () => {
    expect(rowsAfter(context(), OPEN, typed('az-104 STUDY'))).toEqual(['› AZ-104 study'])
    expect(rowsAfter(context(), OPEN, typed('writing'))).toEqual(['› Writing'])
    expect(rowsAfter(context(), OPEN, typed('Writ'))).toEqual(['› Writing', 'Create tag “Writ”'])
  })

  it('compares names the way names.ts does: spaces at the ends and the Unicode form don’t count', () => {
    expect(rowsAfter(context(), OPEN, typed('  Writing  '))).toEqual(['› Writing'])
    // "Café" typed with a combining accent matches "Café" stored with a single character.
    const cafe = tagRecord(6, 'Café')
    expect(rowsAfter(context({ tags: [cafe] }), OPEN, typed('Café'))).toEqual(['› Café'])
    expect(rowsAfter(context({ tags: [cafe] }), OPEN, typed('cafe'))).toEqual(['› Create tag “cafe”'])
  })

  it('names the tag to create without the spaces at its ends: Create tag “Spanish”', () => {
    expect(rowsAfter(context(), OPEN, typed('  Spanish '))).toEqual(['› Create tag “Spanish”'])
    expect(createLabel('  Spanish ')).toBe('Create tag “Spanish”')
  })

  it('only spaces typed counts as nothing typed: "No tag" and every tag, and no Create', () => {
    expect(rowsAfter(context(), OPEN, typed('   '))).toEqual(['› No tag ✓', 'AZ-104 study', 'Portfolio app', 'SC-300 study', 'Writing'])
  })

  it('the current choice keeps its check while filtering', () => {
    expect(rowsAfter(context({ chosen: SC_300.id }), OPEN, typed('study'))).toEqual(['› AZ-104 study', 'SC-300 study ✓', 'Create tag “study”'])
  })
})

describe('the Create row says why it can’t create (D-101, D-102)', () => {
  it('at 30 tags: "You can have up to 30 tags.", and Enter or a press does nothing', () => {
    const atLimit = context({ tags: THIRTY })
    expect(rowsAfter(atLimit, OPEN, typed('Spanish'))).toEqual(['› You can have up to 30 tags.'])
    const row = tagPickerView(pickerAfter(atLimit, OPEN, typed('Spanish')), atLimit).rows[0]
    expect(row).toMatchObject({ kind: 'create', message: true, inert: true })
    expect(lastStep(atLimit, OPEN, typed('Spanish'), ENTER)).toMatchObject({ command: null, focus: null, picker: { creating: false } })
    expect(lastStep(atLimit, OPEN, typed('Spanish'), { type: 'pick', key: CREATE_KEY }).command).toBeNull()
    // A name that is already a tag is still found and picked.
    expect(rowsAfter(atLimit, OPEN, typed('tag 07'))).toEqual(['› tag 07'])
    // 29 tags: Create again.
    expect(rowsAfter(context({ tags: THIRTY.slice(1) }), OPEN, typed('Spanish'))).toEqual(['› Create tag “Spanish”'])
  })

  it('over 24 characters: "At most 24 characters", and Enter does nothing; 24 characters can be created', () => {
    const name24 = 'x'.repeat(24)
    expect(rowsAfter(context(), OPEN, typed(name24))).toEqual([`› Create tag “${name24}”`])
    expect(rowsAfter(context(), OPEN, typed(`${name24}y`))).toEqual(['› At most 24 characters'])
    expect(lastStep(context(), OPEN, typed(`${name24}y`), ENTER).command).toBeNull()
    // Spaces at the ends don't count.
    expect(rowsAfter(context(), OPEN, typed(` ${name24} `))).toEqual([`› Create tag “${name24}”`])
  })

  it('at 30 tags the limit is what it says, even for a name over 24 characters (the rules check the limit first)', () => {
    expect(rowsAfter(context({ tags: THIRTY }), OPEN, typed('y'.repeat(25)))).toEqual(['› You can have up to 30 tags.'])
  })
})

describe('the highlight (D-107)', () => {
  it('starts on the current choice, or on "No tag" when there is none', () => {
    expect(pickerAfter(context({ chosen: WRITING.id }), OPEN).highlight).toBe(WRITING.id)
    expect(pickerAfter(context({ chosen: null }), OPEN).highlight).toBe(NO_TAG_KEY)
  })

  it('starts on the first row if the current choice isn’t in the list', () => {
    expect(pickerAfter(context({ chosen: tagId(99) }), OPEN).highlight).toBe(NO_TAG_KEY)
  })

  it('while typing, is on the first match, or on Create when nothing matches; with the field emptied, back on the current choice', () => {
    const on = context({ chosen: WRITING.id })
    expect(pickerAfter(on, OPEN, typed('s')).highlight).toBe(AZ_104.id)
    expect(pickerAfter(on, OPEN, typed('sc')).highlight).toBe(SC_300.id)
    expect(pickerAfter(on, OPEN, typed('Spanish')).highlight).toBe(CREATE_KEY)
    expect(pickerAfter(on, OPEN, typed('Spanish'), typed('')).highlight).toBe(WRITING.id)
  })

  it('Up and Down move it, and stop at the first and last rows', () => {
    const on = context({ chosen: AZ_104.id })
    expect(rowsAfter(on, OPEN, DOWN)).toEqual(['No tag', 'AZ-104 study ✓', '› Portfolio app', 'SC-300 study', 'Writing'])
    expect(rowsAfter(on, OPEN, UP)).toEqual(['› No tag', 'AZ-104 study ✓', 'Portfolio app', 'SC-300 study', 'Writing'])
    expect(rowsAfter(on, OPEN, UP, UP)).toEqual(['› No tag', 'AZ-104 study ✓', 'Portfolio app', 'SC-300 study', 'Writing'])
    expect(rowsAfter(on, OPEN, DOWN, DOWN, DOWN, DOWN, DOWN)).toEqual(['No tag', 'AZ-104 study ✓', 'Portfolio app', 'SC-300 study', '› Writing'])
    expect(rowsAfter(on, OPEN, typed('study'), DOWN, DOWN)).toEqual(['AZ-104 study ✓', 'SC-300 study', '› Create tag “study”'])
  })

  it('a change from another tab refreshes the list; if the highlighted row has gone, the highlight moves to the first row', () => {
    const before = context({ chosen: null })
    const picker = pickerAfter(before, OPEN, DOWN, DOWN, DOWN) // on SC-300 study
    expect(picker.highlight).toBe(SC_300.id)

    // Another tab renamed Writing: the list follows, the highlight stays.
    const renamed = context({ tags: tagsInUse([AZ_104, PORTFOLIO, SC_300, { ...WRITING, name: 'Blog' }], 'en') })
    expect(currentTagPicker(picker, renamed)).toBe(picker)
    expect(tagPickerView(picker, renamed).rows.map((row) => row.label)).toEqual(['No tag', 'AZ-104 study', 'Blog', 'Portfolio app', 'SC-300 study'])

    // Another tab deleted SC-300 study: the highlight moves to the first row.
    const deleted = context({ tags: tagsInUse([AZ_104, PORTFOLIO, WRITING], 'en') })
    expect(currentTagPicker(picker, deleted)?.highlight).toBe(NO_TAG_KEY)
    expect(tagPickerView(picker, deleted).rows.find((row) => row.highlighted)?.label).toBe('No tag')

    // While typing, the first row is the first match left.
    const typing = pickerAfter(before, OPEN, typed('study'), DOWN) // on SC-300 study
    expect(currentTagPicker(typing, deleted)?.highlight).toBe(AZ_104.id)
  })

  it('a new tag from another tab with the typed name replaces the Create row, and the highlight moves to it', () => {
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

  it('Enter on "No tag" clears the choice: "No tag chosen"', () => {
    expect(lastStep(context({ chosen: WRITING.id }), OPEN, UP, UP, UP, UP, ENTER)).toEqual({
      picker: null,
      command: { type: 'choose', tagId: null, announcement: 'No tag chosen' },
      focus: 'primary',
    })
  })

  it('Enter on the current choice chooses it again: nothing changes, and focus still goes to Start/Pause', () => {
    expect(lastStep(context({ chosen: WRITING.id }), OPEN, ENTER)).toMatchObject({
      command: { type: 'choose', tagId: WRITING.id },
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

describe('creating a tag (D-105, D-107)', () => {
  const SPANISH = tagRecord(7, 'Spanish')
  const creating = (on = context()) => pickerAfter(on, OPEN, typed(' Spanish '), ENTER)

  it('Enter on Create asks for the tag, named without the spaces at its ends, and waits for the result', () => {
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

  it('a save that fails shows "Couldn’t save the tag. Try again." in the Create row, read out, and chooses nothing', () => {
    const failed = tagPickerStep(creating(), { type: 'created', session: 1, result: { type: 'failed' } }, context())
    expect(failed.command).toBeNull()
    expect(failed.focus).toBeNull()
    const view = tagPickerView(failed.picker as TagPicker, context())
    expect(view.rows).toEqual([expect.objectContaining({ key: CREATE_KEY, label: TAG_WORDS.saveFailed, message: true, inert: false, highlighted: true })])
    expect(TAG_WORDS.saveFailed).toBe("Couldn't save the tag. Try again.")
    expect(view.status).toBe(TAG_WORDS.saveFailed)
  })

  it('a retry that fails the same way is read out again: each failure counts as a new announcement (D-109)', () => {
    const failed: TagPickerEvent = { type: 'created', session: 1, result: { type: 'failed' } }
    const first = tagPickerStep(creating(), failed, context()).picker as TagPicker
    const retried = tagPickerStep(first, ENTER, context()).picker as TagPicker
    const second = tagPickerStep(retried, failed, context()).picker as TagPicker
    const views = [tagPickerView(first, context()), tagPickerView(second, context())]
    expect(views.map((view) => view.status)).toEqual([TAG_WORDS.saveFailed, TAG_WORDS.saveFailed])
    expect(views[1].statusCount).toBe(views[0].statusCount + 1)
    expect(heard(views.map((view) => ({ text: view.status, count: view.statusCount })))).toEqual([TAG_WORDS.saveFailed, TAG_WORDS.saveFailed])
    // A picker opened again starts from no failures.
    expect(tagPickerView(pickerAfter(context(), OPEN), context()).statusCount).toBe(0)
  })

  it('after a failed save, Enter tries again, and the next edit puts the row back to Create', () => {
    const failed = tagPickerStep(creating(), { type: 'created', session: 1, result: { type: 'failed' } }, context()).picker
    expect(tagPickerStep(failed, ENTER, context()).command).toEqual({ type: 'create', name: 'Spanish', session: 1 })
    const edited = tagPickerStep(failed, typed('Spanish!'), context()).picker as TagPicker
    expect(tagPickerView(edited, context()).rows.map((row) => row.label)).toEqual(['Create tag “Spanish!”'])
    expect(tagPickerView(edited, context()).status).toBe('')
  })

  it('a refusal shows its message in the Create row, and chooses nothing', () => {
    const refused = tagPickerStep(creating(), { type: 'created', session: 1, result: { type: 'refused', message: TAG_WORDS.tooMany } }, context())
    expect(refused.command).toBeNull()
    expect(tagPickerView(refused.picker as TagPicker, context()).rows.map((row) => row.label)).toEqual([TAG_WORDS.tooMany])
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

  it('the picker opens with only "Tags can’t be changed in this tab right now.": no field, no rows, focus on the picker', () => {
    const opened = lastStep(unreadable, OPEN)
    expect(opened.focus).toBe('picker')
    expect(opened.picker).toMatchObject({ readable: false })
    expect(tagPickerView(opened.picker as TagPicker, unreadable)).toMatchObject({ unreadable: true, rows: [], highlight: null, status: '' })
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
