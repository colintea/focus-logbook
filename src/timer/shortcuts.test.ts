import { describe, expect, it } from 'vitest'
import { type KeyPress, type KeyTarget, keyTargetOf, shortcutFor, shortcutHints } from './shortcuts.ts'
import type { ScreenEvent } from './timerScreen.ts'
import type { TimerView } from './timer.ts'

// Spec 14 (D-75): each key does the right thing in each timer state and
// nothing where it doesn't apply; ignored in text fields, with Ctrl/Cmd/Alt
// held, on auto-repeat and while the discard prompt is open; Space never acts
// twice. (Outside the Timer page there is no listener at all: the page adds it.)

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

/** A key press on the Timer page, with the prompt closed and focus on the page itself unless given. */
function shortcut(state: string, key: KeyPress, { target = 'other', promptOpen = false }: { target?: KeyTarget; promptOpen?: boolean } = {}) {
  return shortcutFor(key, { target, promptOpen, view: STATES[state] })
}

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

  it.each(STATE_NAMES)('%s: T (slice 9), Enter, Esc and other keys do nothing', (state) => {
    for (const key of ['t', 'T', 'Enter', 'Escape', 'x', '1', 'Tab', 'ArrowDown']) {
      expect(shortcut(state, press(key))).toEqual(IGNORED)
    }
  })
})

describe('guards, in every timer state', () => {
  it.each(STATE_NAMES)('%s: ignored while typing in a field, Space included', (state) => {
    for (const key of [' ', 'e', 's', 'Escape']) {
      expect(shortcut(state, press(key), { target: 'field' })).toEqual(IGNORED)
      expect(shortcut(state, press(key), { target: 'field', promptOpen: true })).toEqual(IGNORED)
    }
  })

  it.each(STATE_NAMES)('%s: ignored with Ctrl, Cmd or Alt held, so browser shortcuts keep working', (state) => {
    for (const key of [' ', 'e', 'E', 's', 'S']) {
      for (const modifier of ['ctrlKey', 'metaKey', 'altKey'] as const) {
        expect(shortcut(state, press(key, { [modifier]: true }))).toEqual(IGNORED)
      }
    }
  })

  it.each(STATE_NAMES)('%s: ignored on key auto-repeat; a held Space still doesn’t scroll', (state) => {
    expect(shortcut(state, press(' ', { repeat: true }))).toEqual(IGNORED_NO_SCROLL)
    for (const key of ['e', 's']) {
      expect(shortcut(state, press(key, { repeat: true }))).toEqual(IGNORED)
    }
  })

  it.each(STATE_NAMES)('%s: ignored while the discard prompt is open, where Esc means Keep going', (state) => {
    expect(shortcut(state, press(' '), { promptOpen: true })).toEqual(IGNORED_NO_SCROLL)
    for (const key of ['e', 's', 'S']) {
      expect(shortcut(state, press(key), { promptOpen: true })).toEqual(IGNORED)
    }
    const keepGoing = { event: { type: 'keep_going' }, preventDefault: true }
    expect(shortcut(state, press('Escape'), { promptOpen: true })).toEqual(keepGoing)
    // With focus on Keep going or Discard, too.
    expect(shortcut(state, press('Escape'), { promptOpen: true, target: 'space_control' })).toEqual(keepGoing)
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
  ])('Space presses $name by itself', ({ element }) => {
    expect(keyTargetOf(element)).toBe('space_control')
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

describe('shortcutHints', () => {
  it('lists only the shortcuts that are built, S named for the mode', () => {
    expect(shortcutHints({ mode: 'focus' })).toEqual([
      { key: 'Space', label: 'Start / pause' },
      { key: 'E', label: 'Edit time' },
      { key: 'S', label: 'Stop' },
    ])
    expect(shortcutHints({ mode: 'short_break' }).map((hint) => `${hint.key} ${hint.label}`)).toEqual([
      'Space Start / pause',
      'E Edit time',
      'S Skip break',
    ])
    expect(shortcutHints({ mode: 'long_break' }).at(-1)).toEqual({ key: 'S', label: 'Skip break' })
  })
})
