import { describe, expect, it } from 'vitest'
import { closesRow, isUndoElsewhere, isUndoKey, type KeyPress, type KeyTarget, keyTargetOf, rowListKey, type ShortcutEvent, shortcutFor, type UndoKeyPress } from './shortcuts.ts'
import type { ScreenEvent } from './timerScreen.ts'
import type { TimerView } from './timer.ts'

// Spec 14 (D-75, D-99, D-101): each key does the right thing in each
// timer state and nothing where it doesn't apply; ignored in text fields,
// with Ctrl/Cmd/Alt held, on auto-repeat and while the tag picker or the
// discard prompt is open; Space never acts twice; Space on the pop-out's
// greyed-out switcher starts or pauses, but on a preset's minus or plus at its
// limit it does nothing (D-177); T opens the tag picker during focus (ready,
// running, paused), never during a break; E opens and closes the presets only
// before a focus session, and Esc closes them (D-150).
// (Outside the Today page there is no listener at all: the page adds it.)

type TimerFacts = Pick<TimerView, 'mode' | 'status'>

const STATES: { readonly [name: string]: TimerFacts } = {
  ready: { mode: 'focus', status: 'idle' },
  running: { mode: 'focus', status: 'running' },
  paused: { mode: 'focus', status: 'paused' },
  'break offered': { mode: 'short_break', status: 'idle' },
  'break running': { mode: 'short_break', status: 'running' },
  'break paused': { mode: 'short_break', status: 'paused' },
  'long break offered': { mode: 'long_break', status: 'idle' },
}
const STATE_NAMES = Object.keys(STATES)

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  repeat: false,
  ...more,
})

interface Where {
  readonly target?: KeyTarget
  readonly promptOpen?: boolean
  readonly presetsOpen?: boolean
  readonly notesOpen?: boolean
  readonly rowOpen?: boolean
  readonly tagPickerOpen?: boolean | 'one_line'
  /** The Keyboard shortcuts setting (D-115); on unless given. */
  readonly shortcutsOn?: boolean
}

/** A key press on the Today page, with the presets, the picker and the prompt closed and focus on the page itself unless given. */
function shortcut(
  state: string,
  key: KeyPress,
  { target = 'other', promptOpen = false, presetsOpen = false, notesOpen, rowOpen, tagPickerOpen = false, shortcutsOn = true }: Where = {},
) {
  return shortcutFor(key, { target, promptOpen, presetsOpen, notesOpen, rowOpen, tagPickerOpen, shortcutsOn, view: STATES[state] })
}

/** The states during focus, where T opens the tag picker, and during a break, where it does nothing (D-101). */
const FOCUS_STATES = ['ready', 'running', 'paused']
const BREAK_STATES = STATE_NAMES.filter((name) => !FOCUS_STATES.includes(name))
const OPEN_TAG_PICKER: ShortcutEvent = { type: 'open_tag_picker' }
const TOGGLE_PRESETS: ShortcutEvent = { type: 'toggle_presets' }

const act = (action: 'start' | 'pause' | 'resume' | 'stop' | 'skip'): ScreenEvent => ({ type: 'act', action })
const IGNORED = { event: null, preventDefault: false }
/** Ignored, but Space mustn't scroll the page. */
const IGNORED_NO_SCROLL = { event: null, preventDefault: true }

describe('each key in each timer state', () => {
  it.each([
    { state: 'ready', space: act('start'), e: TOGGLE_PRESETS, s: null },
    { state: 'running', space: act('pause'), e: null, s: act('stop') },
    { state: 'paused', space: act('resume'), e: null, s: act('stop') },
    { state: 'break offered', space: act('start'), e: null, s: act('skip') },
    { state: 'break running', space: act('pause'), e: null, s: act('skip') },
    { state: 'break paused', space: act('resume'), e: null, s: act('skip') },
    { state: 'long break offered', space: act('start'), e: null, s: act('skip') },
  ])('$state: Space, E and S (E only before a focus session: W1, P2)', ({ state, space, e, s }) => {
    expect(shortcut(state, press(' '))).toEqual({ event: space, preventDefault: true })
    for (const key of ['e', 'E']) {
      expect(shortcut(state, press(key))).toEqual(e === null ? IGNORED : { event: e, preventDefault: true })
    }
    for (const key of ['s', 'S']) {
      expect(shortcut(state, press(key))).toEqual(s === null ? IGNORED : { event: s, preventDefault: true })
    }
  })

  it.each(FOCUS_STATES)('%s: T opens the tag picker, and keeps the "t" from being typed into its field (D-101)', (state) => {
    for (const key of ['t', 'T']) {
      expect(shortcut(state, press(key))).toEqual({ event: OPEN_TAG_PICKER, preventDefault: true })
      // With a timer button focused too: buttons don't use T.
      expect(shortcut(state, press(key), { target: 'space_control' })).toEqual({ event: OPEN_TAG_PICKER, preventDefault: true })
    }
  })

  it.each(BREAK_STATES)('%s: T does nothing during a break, which has no tag (D-101)', (state) => {
    for (const key of ['t', 'T']) {
      expect(shortcut(state, press(key))).toEqual(IGNORED)
    }
  })

  it.each(STATE_NAMES)('%s: Enter, Esc and other keys do nothing', (state) => {
    for (const key of ['Enter', 'Escape', 'x', '1', 'Tab', 'ArrowDown']) {
      expect(shortcut(state, press(key))).toEqual(IGNORED)
    }
  })
})

describe('guards, in every timer state', () => {
  it.each(STATE_NAMES)('%s: ignored while typing in a field, Space included', (state) => {
    for (const key of [' ', 'e', 's', 't', 'T', 'Escape']) {
      expect(shortcut(state, press(key), { target: 'field' })).toEqual(IGNORED)
      expect(shortcut(state, press(key), { target: 'field', promptOpen: true })).toEqual(IGNORED)
    }
  })

  it.each(STATE_NAMES)('%s: ignored with Ctrl, Cmd or Alt held, so browser shortcuts keep working', (state) => {
    for (const key of [' ', 'e', 'E', 's', 'S', 't', 'T']) {
      for (const modifier of ['ctrlKey', 'metaKey', 'altKey'] as const) {
        expect(shortcut(state, press(key, { [modifier]: true }))).toEqual(IGNORED)
      }
    }
  })

  it.each(STATE_NAMES)('%s: ignored on key auto-repeat; a held Space still doesn’t scroll', (state) => {
    expect(shortcut(state, press(' ', { repeat: true }))).toEqual(IGNORED_NO_SCROLL)
    for (const key of ['e', 's', 't']) {
      expect(shortcut(state, press(key, { repeat: true }))).toEqual(IGNORED)
    }
  })

  it.each(STATE_NAMES)('%s: ignored while the discard prompt is open, where Esc means Keep going', (state) => {
    expect(shortcut(state, press(' '), { promptOpen: true })).toEqual(IGNORED_NO_SCROLL)
    for (const key of ['e', 's', 'S', 't', 'T']) {
      expect(shortcut(state, press(key), { promptOpen: true })).toEqual(IGNORED)
    }
    const keepGoing = { event: { type: 'keep_going' }, preventDefault: true }
    expect(shortcut(state, press('Escape'), { promptOpen: true })).toEqual(keepGoing)
    // With focus on Keep going or Discard, too.
    expect(shortcut(state, press('Escape'), { promptOpen: true, target: 'space_control' })).toEqual(keepGoing)
  })

  // The picker opens only during focus (D-101).
  it.each(FOCUS_STATES)(
    '%s: every shortcut is ignored while the tag picker is open; its own keys are left to it (D-101)',
    (state) => {
      for (const target of ['field', 'space_control', 'other'] as const) {
        for (const key of ['e', 'E', 's', 'S', 't', 'T', 'Escape', 'Enter', 'Tab', 'ArrowDown', 'ArrowUp']) {
          expect(shortcut(state, press(key), { target, tagPickerOpen: true })).toEqual(IGNORED)
        }
      }
      // Space types in the field; with focus on the picker itself (the D-106 message), it doesn't scroll the page.
      expect(shortcut(state, press(' '), { target: 'field', tagPickerOpen: true })).toEqual(IGNORED)
      expect(shortcut(state, press(' '), { target: 'other', tagPickerOpen: true })).toEqual(IGNORED_NO_SCROLL)
    },
  )

  it('Space on a greyed-out button starts or pauses once: the shortcut acts and the control’s own press is prevented (D-99)', () => {
    const greyed = keyTargetOf({ tagName: 'BUTTON', type: 'button', ariaDisabled: 'true' })
    expect(greyed).toBe('other')
    expect(shortcut('running', press(' '), { target: greyed })).toEqual({ event: act('pause'), preventDefault: true })
    expect(shortcut('paused', press(' '), { target: greyed })).toEqual({ event: act('resume'), preventDefault: true })
    expect(shortcut('break running', press(' '), { target: greyed })).toEqual({ event: act('pause'), preventDefault: true })
    expect(shortcut('break paused', press(' '), { target: greyed })).toEqual({ event: act('resume'), preventDefault: true })
    // S still stops, and a held Space still doesn't repeat.
    expect(shortcut('running', press('s'), { target: greyed })).toEqual({ event: act('stop'), preventDefault: true })
    expect(shortcut('running', press(' ', { repeat: true }), { target: greyed })).toEqual(IGNORED_NO_SCROLL)
  })

  it.each(STATE_NAMES)('%s: Space on a focused button is left to that button, so it never acts twice', (state) => {
    expect(shortcut(state, press(' '), { target: 'space_control' })).toEqual(IGNORED)
    expect(shortcut(state, press(' ', { repeat: true }), { target: 'space_control' })).toEqual(IGNORED)
    expect(shortcut(state, press(' '), { target: 'space_control', promptOpen: true })).toEqual(IGNORED)
  })

  it('E and S still work with a button focused, since buttons don’t use them', () => {
    expect(shortcut('running', press('s'), { target: 'space_control' })).toEqual({ event: act('stop'), preventDefault: true })
    expect(shortcut('ready', press('e'), { target: 'space_control' })).toEqual({ event: TOGGLE_PRESETS, preventDefault: true })
  })

  it('Shift doesn’t block a shortcut (Shift+S, or Caps Lock, gives "S")', () => {
    expect(shortcut('break running', press('S'))).toEqual({ event: act('skip'), preventDefault: true })
  })
})

// Spec 14, "Shortcuts setting" (D-76, D-115): with the setting off, Space, E,
// S and T do nothing in every timer state, Space on a greyed-out control
// included; keys that act on the focused control are left to the
// browser (nothing is prevented); Esc still closes the presets, and keeps going
// in the discard prompt.
describe('with keyboard shortcuts off (D-115)', () => {
  const off = { shortcutsOn: false } as const
  const KEYS = [' ', 'e', 'E', 's', 'S', 't', 'T']
  const greyed = keyTargetOf({ tagName: 'BUTTON', type: 'button', ariaDisabled: 'true' })

  it.each(STATE_NAMES)('%s: Space, E, S and T do nothing, and the browser keeps each key, on the page and on a greyed-out control', (state) => {
    for (const key of KEYS) {
      expect(shortcut(state, press(key), off), `"${key}" on the page`).toEqual(IGNORED)
      expect(shortcut(state, press(key), { ...off, target: greyed }), `"${key}" on a greyed-out control`).toEqual(IGNORED)
      expect(shortcut(state, press(key, { repeat: true }), off), `"${key}" held`).toEqual(IGNORED)
    }
  })

  it('Space on a greyed-out control neither starts nor pauses: the control’s own press, which does nothing, is not prevented (D-99, D-115)', () => {
    expect(greyed).toBe('other')
    for (const state of ['running', 'paused', 'break running', 'break paused']) {
      expect(shortcut(state, press(' '), { ...off, target: greyed })).toEqual(IGNORED)
    }
  })

  it.each(STATE_NAMES)('%s: Space on a focused button is left to that button, which still presses it', (state) => {
    expect(shortcut(state, press(' '), { ...off, target: 'space_control' })).toEqual(IGNORED)
    expect(shortcut(state, press('Enter'), { ...off, target: 'space_control' })).toEqual(IGNORED)
  })

  it.each(STATE_NAMES)('%s: Enter, Esc, Tab and the arrows are left to the browser and the control with focus', (state) => {
    for (const target of ['other', 'space_control', 'field'] as const) {
      for (const key of ['Enter', 'Escape', 'Tab', 'ArrowDown', 'ArrowUp']) {
        expect(shortcut(state, press(key), { ...off, target })).toEqual(IGNORED)
      }
    }
  })

  it('the tag picker keeps its own keys: nothing is prevented, Space and Esc included', () => {
    for (const target of ['field', 'space_control', 'other'] as const) {
      for (const key of [...KEYS, 'Escape', 'Enter', 'Tab', 'ArrowDown']) {
        expect(shortcut('ready', press(key), { ...off, tagPickerOpen: true, target })).toEqual(IGNORED)
      }
    }
  })

  it('Esc still closes the presets, and E doesn’t (P1)', () => {
    expect(shortcut('ready', press('Escape'), { ...off, presetsOpen: true })).toEqual({ event: { type: 'close_presets' }, preventDefault: true })
    expect(shortcut('ready', press('e'), { ...off, presetsOpen: true })).toEqual(IGNORED)
  })

  it.each(STATE_NAMES)('%s: in the discard prompt, Esc still keeps going (the prompt’s own key, not a character shortcut); Space and the letters do nothing', (state) => {
    const keepGoing = { event: { type: 'keep_going' }, preventDefault: true }
    expect(shortcut(state, press('Escape'), { ...off, promptOpen: true })).toEqual(keepGoing)
    expect(shortcut(state, press('Escape'), { ...off, promptOpen: true, target: 'space_control' })).toEqual(keepGoing)
    for (const key of KEYS) {
      expect(shortcut(state, press(key), { ...off, promptOpen: true })).toEqual(IGNORED)
    }
  })

  it('turned back on, every key works again at once (the setting is read at each press)', () => {
    expect(shortcut('running', press(' '), off)).toEqual(IGNORED)
    expect(shortcut('running', press(' '))).toEqual({ event: act('pause'), preventDefault: true })
    expect(shortcut('running', press(' '), { target: greyed })).toEqual({ event: act('pause'), preventDefault: true })
  })
})

describe('keyTargetOf', () => {
  it.each([
    { name: 'a text input', element: { tagName: 'INPUT', type: 'text' } },
    { name: 'an input with no type', element: { tagName: 'INPUT' } },
    { name: 'a number input', element: { tagName: 'INPUT', type: 'number' } },
    { name: 'a search input', element: { tagName: 'INPUT', type: 'search' } },
    { name: 'a range input', element: { tagName: 'INPUT', type: 'range' } },
    { name: 'a textarea', element: { tagName: 'TEXTAREA' } },
    { name: 'a select', element: { tagName: 'SELECT' } },
    { name: 'editable content', element: { tagName: 'DIV', isContentEditable: true } },
    { name: 'a combobox', element: { tagName: 'DIV', role: 'combobox' } },
    { name: 'a textbox role', element: { tagName: 'DIV', role: 'textbox' } },
  ])('$name takes typing: a field', ({ element }) => {
    expect(keyTargetOf(element)).toBe('field')
  })

  it.each([
    { name: 'a button', element: { tagName: 'BUTTON', type: 'button' } },
    { name: 'a checkbox', element: { tagName: 'INPUT', type: 'checkbox' } },
    { name: 'a radio button', element: { tagName: 'INPUT', type: 'radio' } },
    { name: 'a submit input', element: { tagName: 'INPUT', type: 'submit' } },
    { name: 'a summary', element: { tagName: 'SUMMARY' } },
    { name: 'a button role', element: { tagName: 'DIV', role: 'button' } },
    { name: 'a switch role', element: { tagName: 'SPAN', role: 'switch' } },
    { name: 'a button with aria-disabled="false"', element: { tagName: 'BUTTON', type: 'button', ariaDisabled: 'false' } },
  ])('Space presses $name by itself', ({ element }) => {
    expect(keyTargetOf(element)).toBe('space_control')
  })

  it.each([
    { name: 'a greyed-out button', element: { tagName: 'BUTTON', type: 'button', ariaDisabled: 'true' } },
    { name: 'a greyed-out button role', element: { tagName: 'DIV', role: 'button', ariaDisabled: 'true' } },
    { name: 'a greyed-out checkbox', element: { tagName: 'INPUT', type: 'checkbox', ariaDisabled: 'true' } },
  ])('$name doesn’t count as a control Space presses by itself: its press would do nothing (D-99)', ({ element }) => {
    expect(keyTargetOf(element)).toBe('other')
  })

  it('a preset’s minus or plus keeps Space at its limit too, so one press too many never starts the session (P8, D-177)', () => {
    const minus = { tagName: 'BUTTON', type: 'button', dataset: { keepsSpace: '' } }
    for (const ariaDisabled of [null, 'true']) {
      const target = keyTargetOf({ ...minus, ariaDisabled })
      expect(target).toBe('space_control')
      expect(shortcut('ready', press(' '), { target, presetsOpen: true })).toEqual(IGNORED)
      expect(shortcut('ready', press(' ', { repeat: true }), { target, presetsOpen: true })).toEqual(IGNORED)
    }
  })

  it('a greyed-out text field still takes typing', () => {
    expect(keyTargetOf({ tagName: 'INPUT', type: 'text', ariaDisabled: 'true' })).toBe('field')
  })

  it('a greyed-out select (the pop-out’s preset switcher) never opens or changes, so Space there is the shortcut (D-121)', () => {
    const greyedSelect = keyTargetOf({ tagName: 'SELECT', ariaDisabled: 'true' })
    expect(greyedSelect).toBe('other')
    expect(shortcut('running', press(' '), { target: greyedSelect })).toEqual({ event: act('pause'), preventDefault: true })
    expect(shortcut('ready', press(' '), { target: greyedSelect })).toEqual({ event: act('start'), preventDefault: true })
    // aria-disabled="false", or none: a select that works keeps its keys.
    expect(keyTargetOf({ tagName: 'SELECT', ariaDisabled: 'false' })).toBe('field')
    expect(keyTargetOf({ tagName: 'select', ariaDisabled: null })).toBe('field')
    expect(shortcut('running', press(' '), { target: keyTargetOf({ tagName: 'SELECT' }) })).toEqual({ event: null, preventDefault: false })
  })

  it.each([
    { name: 'the page', element: { tagName: 'BODY' } },
    { name: 'a link', element: { tagName: 'A' } },
    { name: 'a group', element: { tagName: 'DIV', role: 'group' } },
    { name: 'nothing', element: null },
  ])('$name is neither', ({ element }) => {
    expect(keyTargetOf(element)).toBe('other')
  })
})

// Handoff 4.3, 4.10 (D-150, D-177).
describe('the presets under the card', () => {
  const open = { presetsOpen: true } as const

  it('E closes them again, and Esc closes them, from the page, a button or a greyed-out control (P1)', () => {
    for (const target of ['other', 'space_control'] as const) {
      expect(shortcut('ready', press('e'), { ...open, target })).toEqual({ event: TOGGLE_PRESETS, preventDefault: true })
      expect(shortcut('ready', press('Escape'), { ...open, target })).toEqual({ event: { type: 'close_presets' }, preventDefault: true })
    }
  })

  it('Esc closes one thing at a time: not from a field, not while the tag list is open, and not held down', () => {
    expect(shortcut('ready', press('Escape'), { ...open, target: 'field' })).toEqual(IGNORED)
    expect(shortcut('ready', press('Escape'), { ...open, tagPickerOpen: true })).toEqual(IGNORED)
    expect(shortcut('ready', press('Escape'), { ...open, tagPickerOpen: 'one_line' })).toEqual(IGNORED)
    expect(shortcut('ready', press('Escape', { repeat: true }), open)).toEqual(IGNORED)
  })

  it('the other keys work while they are open: Space starts, T picks a tag', () => {
    expect(shortcut('ready', press(' '), open)).toEqual({ event: act('start'), preventDefault: true })
    expect(shortcut('ready', press('t'), open)).toEqual({ event: OPEN_TAG_PICKER, preventDefault: true })
  })
})

// R4: P2 (D-176): with no field to type in, the key that opened the list closes it.
describe('T while the tag list is only one line', () => {
  it.each(FOCUS_STATES)('closes it, %s, from the list or the page', (state) => {
    for (const key of ['t', 'T']) {
      expect(shortcut(state, press(key), { tagPickerOpen: 'one_line' })).toEqual({ event: { type: 'close_tag_picker' }, preventDefault: true })
    }
  })

  it('not held down, with Ctrl, in a field, or with the shortcuts off; and no other key does anything', () => {
    const open = { tagPickerOpen: 'one_line' } as const
    expect(shortcut('ready', press('t', { repeat: true }), open)).toEqual(IGNORED)
    expect(shortcut('ready', press('t', { ctrlKey: true }), open)).toEqual(IGNORED)
    expect(shortcut('ready', press('t'), { ...open, target: 'field' })).toEqual(IGNORED)
    expect(shortcut('ready', press('t'), { ...open, shortcutsOn: false })).toEqual(IGNORED)
    for (const key of ['e', 's']) {
      expect(shortcut('running', press(key), open)).toEqual(IGNORED)
    }
    expect(shortcut('ready', press(' '), open)).toEqual(IGNORED_NO_SCROLL)
  })

  it('a list with its field still takes T as a letter', () => {
    expect(shortcut('ready', press('t'), { tagPickerOpen: true })).toEqual(IGNORED)
  })
})

// D-186, slice R8b's check R6: the list's own keys are tagPickerKey's; these are all the others.
describe('rowListKey: a key in the tag list of a finished session’s row', () => {
  const WITH_FIELD = { oneLine: false, shortcutsOn: true }
  const ONE_LINE = { oneLine: true, shortcutsOn: true }
  const KEYS = [' ', 't', 'T', 's', 'e', 'n', 'x', '1', 'Enter', 'Home', 'Backspace']

  it('none of them reaches the timer or the page, with the field and with the one line, and with the shortcuts off', () => {
    for (const list of [WITH_FIELD, ONE_LINE, { ...WITH_FIELD, shortcutsOn: false }, { ...ONE_LINE, shortcutsOn: false }]) {
      for (const key of KEYS) {
        expect(rowListKey(press(key), list).stays, key).toBe(true)
      }
    }
  })

  it('with the field they are typed, T and Space too', () => {
    for (const key of KEYS) {
      expect(rowListKey(press(key), WITH_FIELD), key).toEqual({ closes: false, stays: true, preventDefault: false })
    }
  })

  it('on the one line T closes it, and Space does nothing: it doesn’t scroll the page either', () => {
    for (const key of ['t', 'T']) {
      expect(rowListKey(press(key), ONE_LINE)).toEqual({ closes: true, stays: true, preventDefault: false })
    }
    expect(rowListKey(press(' '), ONE_LINE)).toEqual({ closes: false, stays: true, preventDefault: true })
    expect(rowListKey(press('t', { repeat: true }), ONE_LINE).closes).toBe(false)
    expect(rowListKey(press('t'), { ...ONE_LINE, shortcutsOn: false }).closes).toBe(false)
  })

  it('with Ctrl, Cmd or Alt a key means what it means anywhere: Undo still hears its own', () => {
    for (const more of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      for (const key of ['z', 't', ' ']) {
        expect(rowListKey(press(key, more), ONE_LINE)).toEqual({ closes: false, stays: false, preventDefault: false })
      }
    }
  })
})

// Spec 3.8, 6.8 (D-152): on every page, with the shortcuts off too; the shell listens for it.
describe('isUndoKey: Ctrl+Z and Cmd+Z', () => {
  const undo = (more: Partial<UndoKeyPress> = {}): UndoKeyPress => ({ ...press('z', { ctrlKey: true }), shiftKey: false, ...more })
  const page = { tagName: 'BODY' }

  it('are Undo on the page, a button, a link, a switch and a slider, with Caps Lock on too', () => {
    for (const element of [null, page, { tagName: 'BUTTON' }, { tagName: 'A' }, { tagName: 'BUTTON', role: 'switch' }, { tagName: 'INPUT', type: 'range' }, { tagName: 'INPUT', type: 'checkbox' }]) {
      expect(isUndoKey(undo(), element)).toBe(true)
      expect(isUndoKey(undo({ ctrlKey: false, metaKey: true }), element)).toBe(true)
    }
    expect(isUndoKey(undo({ key: 'Z' }), page)).toBe(true)
  })

  it.each([
    { name: 'the task name’s field', element: { tagName: 'INPUT', type: 'text' } },
    { name: 'an input with no type', element: { tagName: 'INPUT' } },
    { name: 'the tag picker’s field', element: { tagName: 'INPUT', type: 'text', role: 'combobox' } },
    { name: 'a text area', element: { tagName: 'TEXTAREA' } },
    { name: 'editable text', element: { tagName: 'DIV', isContentEditable: true } },
  ])('in $name they undo your typing', ({ element }) => {
    expect(isUndoKey(undo(), element)).toBe(false)
    expect(isUndoKey(undo({ ctrlKey: false, metaKey: true }), element)).toBe(false)
  })

  it('stay Undo while held down, so the repeats never reach the browser’s own undo', () => {
    expect(isUndoKey(undo({ repeat: true }), page)).toBe(true)
  })

  it('are nothing without Ctrl or Cmd, with Shift (redo) or Alt, or with another letter', () => {
    expect(isUndoKey(undo({ ctrlKey: false }), page)).toBe(false)
    expect(isUndoKey(undo({ shiftKey: true }), page)).toBe(false)
    expect(isUndoKey(undo({ altKey: true }), page)).toBe(false)
    expect(isUndoKey(undo({ key: 'y' }), page)).toBe(false)
  })

  it('are no shortcut of the Today page, in any state', () => {
    for (const state of STATE_NAMES) {
      expect(shortcut(state, press('z', { ctrlKey: true }))).toEqual({ event: null, preventDefault: false })
    }
  })
})

// Spec 3.8 and 14 (D-178), slice R6a's checks U1 to U3: Chrome keeps one undo history for the whole page. The shell
// asks this for every beforeinput; that it does is checked in the browser.
describe('isUndoElsewhere: the browser’s own undo stays in its field', () => {
  const name = { tagName: 'INPUT' }
  const note = { tagName: 'TEXTAREA' }

  it.each(['historyUndo', 'historyRedo'])('%s is stopped when it would change another field, or one while you are in none', (inputType) => {
    expect(isUndoElsewhere({ inputType, target: name }, note)).toBe(true)
    expect(isUndoElsewhere({ inputType, target: note }, name)).toBe(true)
    expect(isUndoElsewhere({ inputType, target: name }, { tagName: 'BUTTON' })).toBe(true)
    expect(isUndoElsewhere({ inputType, target: name }, null)).toBe(true)
  })

  it.each(['historyUndo', 'historyRedo'])('%s runs in the field you are in', (inputType) => {
    expect(isUndoElsewhere({ inputType, target: note }, note)).toBe(false)
  })

  it('nothing else is stopped', () => {
    for (const inputType of ['insertText', 'insertFromPaste', 'insertLineBreak', 'deleteContentBackward', '']) {
      expect(isUndoElsewhere({ inputType, target: name }, note)).toBe(false)
    }
  })
})

// Slice R6b, F1 (handoff 4.10; D-179): one thing at a time, the open row before what is out from under the card.
describe('Esc and an open row', () => {
  const ESC = press('Escape')
  const CLOSE_ROW = { event: { type: 'close_row' }, preventDefault: true }

  it.each(STATE_NAMES)('closes the row, and the notes or the presets only after it, while the timer is %s', (state) => {
    expect(shortcut(state, ESC, { rowOpen: true, notesOpen: true })).toEqual(CLOSE_ROW)
    expect(shortcut(state, ESC, { rowOpen: true, presetsOpen: true })).toEqual(CLOSE_ROW)
    expect(shortcut(state, ESC, { rowOpen: false, notesOpen: true })).toEqual({ event: { type: 'close_notes' }, preventDefault: true })
    expect(shortcut(state, ESC, { rowOpen: false, presetsOpen: true })).toEqual({ event: { type: 'close_presets' }, preventDefault: true })
  })

  it('also from the row’s own button, and with the shortcuts off, since it isn’t a letter key', () => {
    expect(shortcut('ready', ESC, { rowOpen: true, target: 'space_control' })).toEqual(CLOSE_ROW)
    expect(shortcut('ready', ESC, { rowOpen: true, shortcutsOn: false })).toEqual(CLOSE_ROW)
  })

  it('not from a field, which it leaves first, nor held down, nor while the tag picker is open', () => {
    for (const where of [{ target: 'field' }, { tagPickerOpen: true }, { tagPickerOpen: 'one_line' }] as const) {
      expect(shortcut('ready', ESC, { rowOpen: true, ...where }).event).toBeNull()
    }
    expect(shortcut('ready', press('Escape', { repeat: true }), { rowOpen: true, notesOpen: true }).event).toBeNull()
  })

  it('works by itself in a tab without the timer, where nothing else on the page listens for keys', () => {
    expect(closesRow(ESC, { target: 'other', rowOpen: true })).toBe(true)
    expect(closesRow(ESC, { target: 'space_control', rowOpen: true })).toBe(true)
    expect(closesRow(ESC, { target: 'field', rowOpen: true })).toBe(false)
    expect(closesRow(ESC, { target: 'other', rowOpen: false })).toBe(false)
    expect(closesRow(ESC, { target: 'other' })).toBe(false)
    for (const held of [{ repeat: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect(closesRow(press('Escape', held), { target: 'other', rowOpen: true })).toBe(false)
    }
    expect(closesRow(press('n'), { target: 'other', rowOpen: true })).toBe(false)
  })

  it('Space on a row presses the row, and never starts the timer (O1)', () => {
    for (const state of STATE_NAMES) {
      expect(shortcut(state, press(' '), { rowOpen: true, target: keyTargetOf({ tagName: 'BUTTON', type: 'button' }) })).toEqual({ event: null, preventDefault: false })
    }
  })
})
