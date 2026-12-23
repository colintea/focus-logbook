import { describe, expect, it } from 'vitest'
import { isUndoKey, type KeyPress, type KeyTarget, keyTargetOf, type ShortcutEvent, shortcutFor, type UndoKeyPress } from './shortcuts.ts'
import type { ScreenEvent } from './timerScreen.ts'
import type { TimerView } from './timer.ts'

// Spec 14 (D-75, D-78, D-99, D-101): each key does the right thing in each
// timer state and nothing where it doesn't apply; ignored in text fields,
// with Ctrl/Cmd/Alt held, on auto-repeat and while the edit popover, the
// preset editor (or its delete confirmation), the tag picker or the discard
// prompt is open (S with focus on the popover's OK button does nothing);
// Space never acts twice; Space on a greyed-out chip starts or pauses; T opens
// the tag picker during focus (ready, running, paused), never during a break.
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
  readonly editOpen?: boolean
  readonly promptOpen?: boolean
  readonly presetEditorOpen?: boolean
  readonly tagPickerOpen?: boolean | 'one_line'
  /** The Keyboard shortcuts setting (D-115); on unless given. */
  readonly shortcutsOn?: boolean
}

/** A key press on the Timer page, with the popovers, the picker and the prompt closed and focus on the page itself unless given. */
function shortcut(
  state: string,
  key: KeyPress,
  { target = 'other', editOpen = false, promptOpen = false, presetEditorOpen = false, tagPickerOpen = false, shortcutsOn = true }: Where = {},
) {
  return shortcutFor(key, { target, editOpen, promptOpen, presetEditorOpen, tagPickerOpen, shortcutsOn, view: STATES[state] })
}

/** The states during focus, where T opens the tag picker, and during a break, where it does nothing (D-101). */
const FOCUS_STATES = ['ready', 'running', 'paused']
const BREAK_STATES = STATE_NAMES.filter((name) => !FOCUS_STATES.includes(name))
const OPEN_TAG_PICKER: ShortcutEvent = { type: 'open_tag_picker' }

const act = (action: 'start' | 'pause' | 'resume' | 'stop' | 'skip'): ScreenEvent => ({ type: 'act', action })
const IGNORED = { event: null, preventDefault: false }
/** Ignored, but Space mustn't scroll the page. */
const IGNORED_NO_SCROLL = { event: null, preventDefault: true }

describe('each key in each timer state', () => {
  it.each([
    { state: 'ready', space: act('start'), e: { type: 'open_edit' }, s: null },
    { state: 'running', space: act('pause'), e: null, s: act('stop') },
    { state: 'paused', space: act('resume'), e: null, s: act('stop') },
    { state: 'break offered', space: act('start'), e: { type: 'open_edit' }, s: act('skip') },
    { state: 'break running', space: act('pause'), e: null, s: act('skip') },
    { state: 'break paused', space: act('resume'), e: null, s: act('skip') },
    { state: 'long break offered', space: act('start'), e: { type: 'open_edit' }, s: act('skip') },
  ] as const)('$state: Space, E and S', ({ state, space, e, s }) => {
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

  // The popover opens only before a run starts.
  it.each(['ready', 'break offered', 'long break offered'])(
    '%s: every shortcut is ignored while the edit popover is open; its own keys are left to it',
    (state) => {
      for (const target of ['field', 'space_control', 'other'] as const) {
        for (const key of ['e', 'E', 's', 'S', 't', 'Escape', 'Enter', 'Tab']) {
          expect(shortcut(state, press(key), { target, editOpen: true })).toEqual(IGNORED)
        }
      }
      // Space types in the field and presses OK or Cancel; elsewhere in the popover it doesn't scroll the page.
      expect(shortcut(state, press(' '), { target: 'field', editOpen: true })).toEqual(IGNORED)
      expect(shortcut(state, press(' '), { target: 'space_control', editOpen: true })).toEqual(IGNORED)
      expect(shortcut(state, press(' '), { target: 'other', editOpen: true })).toEqual(IGNORED_NO_SCROLL)
    },
  )

  // The preset editor opens only when presets can change: a focus session ready or a break on offer (D-90).
  it.each(['ready', 'break offered', 'long break offered'])(
    '%s: every shortcut is ignored while the preset editor or its delete confirmation is open; its own keys are left to it (D-99)',
    (state) => {
      for (const target of ['field', 'space_control', 'other'] as const) {
        for (const key of ['e', 'E', 's', 'S', 't', 'T', 'Escape', 'Enter', 'Tab']) {
          expect(shortcut(state, press(key), { target, presetEditorOpen: true })).toEqual(IGNORED)
        }
      }
      // Space types in a field and presses Save, Cancel, Keep or Delete; elsewhere in the editor it doesn't scroll the page.
      expect(shortcut(state, press(' '), { target: 'field', presetEditorOpen: true })).toEqual(IGNORED)
      expect(shortcut(state, press(' '), { target: 'space_control', presetEditorOpen: true })).toEqual(IGNORED)
      expect(shortcut(state, press(' '), { target: 'other', presetEditorOpen: true })).toEqual(IGNORED_NO_SCROLL)
    },
  )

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

  it('Space on a greyed-out chip, pencil or + Preset starts or pauses once: the shortcut acts and the control’s own press is prevented (D-99)', () => {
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

  it('S with focus on the popover’s OK button does nothing, though S skips a break on offer', () => {
    expect(shortcut('break offered', press('s'), { target: 'space_control' })).toEqual({
      event: act('skip'),
      preventDefault: true,
    })
    for (const key of ['s', 'S']) {
      expect(shortcut('break offered', press(key), { target: 'space_control', editOpen: true })).toEqual(IGNORED)
      expect(shortcut('long break offered', press(key), { target: 'space_control', editOpen: true })).toEqual(IGNORED)
    }
  })

  it.each(STATE_NAMES)('%s: Space on a focused button is left to that button, so it never acts twice', (state) => {
    expect(shortcut(state, press(' '), { target: 'space_control' })).toEqual(IGNORED)
    expect(shortcut(state, press(' ', { repeat: true }), { target: 'space_control' })).toEqual(IGNORED)
    expect(shortcut(state, press(' '), { target: 'space_control', promptOpen: true })).toEqual(IGNORED)
  })

  it('E and S still work with a button focused, since buttons don’t use them', () => {
    expect(shortcut('running', press('s'), { target: 'space_control' })).toEqual({ event: act('stop'), preventDefault: true })
    expect(shortcut('ready', press('e'), { target: 'space_control' })).toEqual({
      event: { type: 'open_edit' },
      preventDefault: true,
    })
  })

  it('Shift doesn’t block a shortcut (Shift+S, or Caps Lock, gives "S")', () => {
    expect(shortcut('break running', press('S'))).toEqual({ event: act('skip'), preventDefault: true })
  })
})

// Spec 14, "Shortcuts setting" (D-76, D-115): with the setting off, Space, E,
// S and T do nothing in every timer state, Space on a greyed-out preset
// control included; keys that act on the focused control are left to the
// browser (nothing is prevented); Esc in the discard prompt still keeps going.
describe('with keyboard shortcuts off (D-115)', () => {
  const off = { shortcutsOn: false } as const
  const KEYS = [' ', 'e', 'E', 's', 'S', 't', 'T']
  const greyed = keyTargetOf({ tagName: 'BUTTON', type: 'button', ariaDisabled: 'true' })

  it.each(STATE_NAMES)('%s: Space, E, S and T do nothing, and the browser keeps each key, on the page and on a greyed-out chip', (state) => {
    for (const key of KEYS) {
      expect(shortcut(state, press(key), off), `"${key}" on the page`).toEqual(IGNORED)
      expect(shortcut(state, press(key), { ...off, target: greyed }), `"${key}" on a greyed-out chip`).toEqual(IGNORED)
      expect(shortcut(state, press(key, { repeat: true }), off), `"${key}" held`).toEqual(IGNORED)
    }
  })

  it('Space on a greyed-out chip, pencil or + Preset neither starts nor pauses: the control’s own press, which does nothing, is not prevented (D-99, D-115)', () => {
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

  it('the popovers, the preset editor and the tag picker keep their own keys: nothing is prevented, Space and Esc included', () => {
    for (const where of [{ editOpen: true }, { presetEditorOpen: true }, { tagPickerOpen: true }]) {
      for (const target of ['field', 'space_control', 'other'] as const) {
        for (const key of [...KEYS, 'Escape', 'Enter', 'Tab', 'ArrowDown']) {
          expect(shortcut('ready', press(key), { ...off, ...where, target })).toEqual(IGNORED)
        }
      }
    }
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
