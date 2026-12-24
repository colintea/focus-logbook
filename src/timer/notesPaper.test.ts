import { describe, expect, it } from 'vitest'
import { NOTES_WORDS, notesButton, type NotesEvent, notesStep, paperShows } from './notesPaper.ts'
import { PANEL_CLOSED, panelStep } from './presetPanel.ts'
import { type ShortcutContext, shortcutFor } from './shortcuts.ts'
import { focusOnTimerChange, focusToMove, isFocusOnTimer } from './timerScreen.ts'
import { createTimerState } from './timer.ts'
import { ONLY_POMODORO } from '../testing/presets.ts'

// Handoff 4.2, 4.4 and 4.10, spec 6.8 (D-178): the Notes button, the paper,
// its keys and where focus goes: slice R6a's checks G1 to G9 and F1 to F5.

describe('the Notes button', () => {
  it('says whether there is a note, and what it does (G2, G3)', () => {
    expect(notesButton({ open: false, written: false, shortcutsOn: true })).toEqual({ name: 'Notes', tooltip: 'Open the notes (N)' })
    expect(notesButton({ open: true, written: false, shortcutsOn: true })).toEqual({ name: 'Notes', tooltip: 'Tuck the notes away (N)' })
    expect(notesButton({ open: false, written: true, shortcutsOn: false })).toEqual({ name: 'Notes, has a note', tooltip: 'Open the notes' })
    expect(notesButton({ open: true, written: true, shortcutsOn: false })).toEqual({ name: 'Notes, has a note', tooltip: 'Tuck the notes away' })
    // The words on screen are in the spoken name (D-108).
    expect(NOTES_WORDS.written).toContain(NOTES_WORDS.notes)
    expect(NOTES_WORDS.hint).toBe('Jot it down and get back to it')
  })
})

describe('the paper', () => {
  it('shows its edge when it is closed, there is a note, and the presets are closed; never both papers (G4, G9)', () => {
    expect(paperShows({ open: true, written: false, presetsOpen: false })).toBe('open')
    expect(paperShows({ open: true, written: true, presetsOpen: false })).toBe('open')
    expect(paperShows({ open: false, written: true, presetsOpen: false })).toBe('edge')
    expect(paperShows({ open: false, written: false, presetsOpen: false })).toBe('nothing')
    for (const open of [true, false]) {
      for (const written of [true, false]) {
        expect(paperShows({ open, written, presetsOpen: true })).toBe('nothing')
      }
    }
  })

  it.each<readonly [string, boolean, NotesEvent, ReturnType<typeof notesStep>]>([
    ['the button opens it with the cursor in the note (F1)', false, { type: 'toggle', by: 'press' }, { open: true, focus: 'note', says: null }],
    ['N too (F1)', false, { type: 'toggle', by: 'key' }, { open: true, focus: 'note', says: null }],
    ['the button closes it and keeps focus (F3)', true, { type: 'toggle', by: 'press' }, { open: false, focus: 'button', says: null }],
    ['N closes it, says so, and leaves focus where it is (F1, A1)', true, { type: 'toggle', by: 'key' }, { open: false, focus: null, says: 'Notes closed' }],
    ['Esc in the note goes to the main button, and the paper stays open (F2)', true, { type: 'escape' }, { open: true, focus: 'primary', says: null }],
    ['the next Esc closes it, and says so (F2, A1)', true, { type: 'close' }, { open: false, focus: null, says: 'Notes closed' }],
    ['the presets opening close it, and only they are read out (G9, A2)', true, { type: 'presets_opened' }, { open: false, focus: 'preset_name_from_note', says: null }],
  ])('%s', (_what, open, event, expected) => {
    expect(notesStep(open, event)).toEqual(expected)
  })

  it('opening it closes the presets, and finishes what was being typed there (G9)', () => {
    const state = createTimerState(ONLY_POMODORO)
    const open = panelStep(PANEL_CLOSED, { type: 'toggle', by: 'press' }, { state, unread: false }).panel
    const naming = panelStep(open, { type: 'type', field: 'name', text: 'Piano' }, { state, unread: false }).panel
    expect(panelStep(naming, { type: 'notes_opened' }, { state, unread: false })).toMatchObject({
      panel: PANEL_CLOSED,
      commands: [{ type: 'edit', draft: { name: 'Piano' } }, { type: 'drop_untouched' }],
      focus: null,
    })
  })
})

describe('its keys (F1, F2, handoff 4.10)', () => {
  const press = (key: string, more: object = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, ...more })
  const context: ShortcutContext = { target: 'other', promptOpen: false, presetsOpen: false, notesOpen: false, tagPickerOpen: false, shortcutsOn: true, view: { mode: 'focus', status: 'idle' } }
  const NOTHING = { event: null, preventDefault: false }

  it('N opens and closes the notes, in every state the card can be in, and isn’t typed into the note', () => {
    for (const mode of ['focus', 'short_break', 'long_break'] as const) {
      for (const status of ['idle', 'running', 'paused'] as const) {
        for (const notesOpen of [true, false]) {
          for (const key of ['n', 'N']) {
            expect(shortcutFor(press(key), { ...context, notesOpen, view: { mode, status } })).toEqual({ event: { type: 'toggle_notes' }, preventDefault: true })
          }
        }
      }
    }
    expect(shortcutFor(press('n'), { ...context, target: 'space_control' })).toEqual({ event: { type: 'toggle_notes' }, preventDefault: true })
  })

  it('not in a field, with Ctrl, Cmd or Alt, held down, with a list open, or with keys off', () => {
    expect(shortcutFor(press('n'), { ...context, target: 'field' })).toEqual(NOTHING)
    for (const held of ['ctrlKey', 'metaKey', 'altKey', 'repeat']) {
      expect(shortcutFor(press('n', { [held]: true }), context)).toEqual(NOTHING)
    }
    expect(shortcutFor(press('n'), { ...context, tagPickerOpen: true })).toEqual(NOTHING)
    expect(shortcutFor(press('n'), { ...context, tagPickerOpen: 'one_line' })).toEqual(NOTHING)
    expect(shortcutFor(press('n'), { ...context, shortcutsOn: false })).toEqual(NOTHING)
  })

  it('nor where there are no notes: the old pop-out', () => {
    const { notesOpen: _notesOpen, ...withoutNotes } = context
    expect(shortcutFor(press('n'), withoutNotes)).toEqual(NOTHING)
    expect(shortcutFor(press('Escape'), withoutNotes)).toEqual(NOTHING)
  })

  it('Esc closes the notes, with keys off too, but not in a field, from a held key, or before a list that is open', () => {
    const open = { ...context, notesOpen: true }
    const closes = { event: { type: 'close_notes' }, preventDefault: true }
    expect(shortcutFor(press('Escape'), open)).toEqual(closes)
    expect(shortcutFor(press('Escape'), { ...open, target: 'space_control', shortcutsOn: false })).toEqual(closes)
    expect(shortcutFor(press('Escape'), context)).toEqual(NOTHING)
    expect(shortcutFor(press('Escape'), { ...open, target: 'field' })).toEqual(NOTHING)
    expect(shortcutFor(press('Escape', { repeat: true }), open)).toEqual(NOTHING)
    expect(shortcutFor(press('Escape'), { ...open, tagPickerOpen: true })).toEqual(NOTHING)
  })

  it('while you type in the note, "s", "n", "e", "t" and Space are letters (F5)', () => {
    for (const key of ['s', 'n', 'e', 't', ' ']) {
      expect(shortcutFor(press(key), { ...context, notesOpen: true, target: 'field', view: { mode: 'short_break', status: 'idle' } })).toEqual(NOTHING)
    }
  })
})

describe('a session that ends (F4, F5)', () => {
  const running = { mode: 'focus', status: 'running', elapsedSeconds: 1500 } as const
  const over = { mode: 'short_break', status: 'idle', elapsedSeconds: 0 } as const
  /** An element inside others, each with these attributes. */
  const inside = (...attributes: string[]) => ({ closest: (selector: string) => (attributes.includes(selector.slice(1, -1)) ? {} : null) })

  it('takes focus to the main button only from a timer control: not from the note or the Notes button', () => {
    const target = focusOnTimerChange({ askingStop: false }, running, over)
    expect(target).toBe('primary')
    expect(focusToMove(target, isFocusOnTimer(inside('data-timer-control')))).toBe('primary')
    // Neither has the mark (checked on the rendered card in App.test.tsx).
    expect(focusToMove(target, isFocusOnTimer(inside()))).toBeNull()
  })
})
