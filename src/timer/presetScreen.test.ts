import { describe, expect, it } from 'vitest'
import { DEEP_WORK, DEEP_WORK_LENGTHS, ONLY_POMODORO, POMODORO_AND_DEEP_WORK, POMODORO_PRESET, presetRecord } from '../testing/presets.ts'
import { POMODORO_ID } from './defaults.ts'
import { MAX_PRESETS, type Preset, PRESET_WORDS, type PresetForm, presetsInUse } from './presets.ts'
import {
  canDeletePreset,
  chipLabel,
  chipName,
  currentPresetEditor,
  deleteQuestion,
  editPresetName,
  NEW_PRESET_FORM,
  PRESET_SCREEN_WORDS,
  type PresetEditor,
  presetEditorView,
  type PresetEvent,
  presetRangeText,
  presetRow,
  presetStep,
  runPresetCommand,
  SCREEN_MAX_PRESETS,
  selectedAnnouncement,
} from './presetScreen.ts'
import {
  createTimerState,
  editPreset,
  pauseTimer,
  startTimer,
  type Step,
  stopFocus,
  type TimerContext,
  type TimerState,
  viewTimer,
} from './timer.ts'
import { createTimerStore } from './timerStore.ts'

// Spec 14 (D-90, D-92, D-96 to D-99): the chips are greyed out with the
// right tooltip while a run is under way and active otherwise; + Preset says
// "You can have up to 8 presets." at 8, even during a run; each invalid input
// shows its message under its own field; Cancel, Esc and clicking outside
// change nothing; New preset fills in 25 / 5 / 15 after 4 even after Pomodoro
// was edited; Delete asks first, isn't offered for a new or the only preset;
// and focus goes where D-99 says after each step. How the screen renders this
// is checked in a headless browser (D-69).

const MINUTE = 60_000
/** Thursday 2026-12-10, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-10T14:00:00Z')
const at = (minutes: number): number => T0 + minutes * MINUTE
const NEW_ID = '7c1e4b2a-9d3f-4e8a-b6c5-0f2d1a3e5b79'

function ctx(now: number): TimerContext {
  return { now, timeZone: 'America/Toronto', newId: () => NEW_ID }
}

function ok(step: Step): TimerState {
  expect(step.error).toBeNull()
  return step.state
}

const READY = createTimerState(POMODORO_AND_DEEP_WORK)

/** Each state where a run is under way, and the words greying out the chips there (D-90). */
function underWay(): readonly [string, TimerState, string][] {
  const running = ok(startTimer(READY, ctx(at(0))))
  const paused = ok(pauseTimer(running, ctx(at(5))))
  const offered = stopFocus(running, ctx(at(20))).state
  const onBreak = ok(startTimer(offered, ctx(at(21))))
  const breakPaused = ok(pauseTimer(onBreak, ctx(at(22))))
  return [
    ['a running focus session', running, PRESET_WORDS.focusUnderWay],
    ['a paused focus session', paused, PRESET_WORDS.focusUnderWay],
    ['a running break', onBreak, PRESET_WORDS.breakUnderWay],
    ['a paused break', breakPaused, PRESET_WORDS.breakUnderWay],
  ]
}

/** A break on offer after one focus session stopped at 20 minutes. */
function breakOnOffer(state: TimerState = READY): TimerState {
  const running = ok(startTimer(state, ctx(at(0))))
  const offered = stopFocus(running, ctx(at(20))).state
  expect(viewTimer(offered, ctx(at(20)))).toMatchObject({ mode: 'short_break', status: 'idle' })
  return offered
}

/** `count` presets in use: Pomodoro, then Preset 2, Preset 3... */
function presetsUpTo(count: number): Preset[] {
  return [
    POMODORO_PRESET,
    ...Array.from({ length: count - 1 }, (_, index) =>
      presetRecord(`00000000-0000-4000-8000-00000000000${index + 1}`, `Preset ${index + 2}`, DEEP_WORK_LENGTHS, index + 1),
    ),
  ]
}

/** Runs events one after another, from a closed editor; returns every step. */
function run(state: TimerState, ...events: PresetEvent[]) {
  let editor: PresetEditor | null = null
  return events.map((event) => {
    const result = presetStep(editor, event, state)
    editor = result.editor
    return result
  })
}

/** Runs events and returns the last step. */
function last(state: TimerState, ...events: PresetEvent[]) {
  const steps = run(state, ...events)
  return steps[steps.length - 1]
}

const typed = (field: keyof PresetForm, text: string): PresetEvent => ({ type: 'field', field, text })

/** The editor's fields set to `form`, typed one at a time. */
const typedForm = (form: Partial<PresetForm>): PresetEvent[] =>
  (Object.entries(form) as [keyof PresetForm, string][]).map(([field, text]) => typed(field, text))

describe('the words on the chips and in the editor (spec 6.1, D-97, D-98)', () => {
  it('labels each chip "Name · focus / short break" and names it in words, name first', () => {
    expect(chipLabel(POMODORO_PRESET)).toBe('Pomodoro · 25 / 5')
    expect(chipName(POMODORO_PRESET)).toBe('Pomodoro, 25 minute focus, 5 minute break')
    expect(chipLabel(DEEP_WORK)).toBe('Deep work · 50 / 10')
    expect(chipName(DEEP_WORK)).toBe('Deep work, 50 minute focus, 10 minute break')
  })

  it('names the pencil after the preset it edits, and the delete question after the preset', () => {
    expect(editPresetName(POMODORO_PRESET)).toBe('Edit the Pomodoro preset')
    expect(deleteQuestion(DEEP_WORK)).toBe('Delete Deep work?')
    expect(PRESET_SCREEN_WORDS).toMatchObject({
      group: 'Presets',
      addPresetSign: '+',
      addPreset: 'Preset',
      editTooltip: 'Edit preset',
      editTitle: 'Edit preset',
      newTitle: 'New preset',
      save: 'Save preset',
      cancel: 'Cancel',
      deletePreset: 'Delete preset',
      keep: 'Keep',
      delete: 'Delete',
    })
  })

  it('names + Preset "New preset", the title of the editor it opens, which still contains the visible word (D-97)', () => {
    expect(PRESET_SCREEN_WORDS.addPresetName).toBe('New preset')
    expect(PRESET_SCREEN_WORDS.addPresetName).toBe(PRESET_SCREEN_WORDS.newTitle)
    expect(PRESET_SCREEN_WORDS.addPresetName.toLowerCase()).toContain(PRESET_SCREEN_WORDS.addPreset.toLowerCase())
  })

  it('announces a switch as "<name> selected" (D-99)', () => {
    expect(selectedAnnouncement(DEEP_WORK)).toBe('Deep work selected')
    expect(selectedAnnouncement(POMODORO_PRESET)).toBe('Pomodoro selected')
  })

  it('shows each length’s allowed range under it, in its own unit', () => {
    expect(presetRangeText('focusMinutes')).toBe('15–180 min')
    expect(presetRangeText('shortBreakMinutes')).toBe('1–30 min')
    expect(presetRangeText('longBreakMinutes')).toBe('5–60 min')
    expect(presetRangeText('longBreakAfter')).toBe('2–8 sessions')
  })
})

describe('the chip row (D-90, D-96, D-97)', () => {
  it('has one chip per preset in use, in the order they were added; the selected one carries the pencil', () => {
    const deleted = { ...presetRecord('9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', 'Old', DEEP_WORK_LENGTHS, 2), deleted: true }
    const row = presetRow(createTimerState([...POMODORO_AND_DEEP_WORK, deleted], DEEP_WORK.id))
    expect(row.chips).toEqual([
      {
        id: POMODORO_ID,
        label: 'Pomodoro · 25 / 5',
        name: 'Pomodoro, 25 minute focus, 5 minute break',
        selected: false,
        editName: 'Edit the Pomodoro preset',
      },
      {
        id: DEEP_WORK.id,
        label: 'Deep work · 50 / 10',
        name: 'Deep work, 50 minute focus, 10 minute break',
        selected: true,
        editName: 'Edit the Deep work preset',
      },
    ])
  })

  it('is active with a focus session ready to start, and with a break on offer', () => {
    expect(presetRow(READY)).toMatchObject({ greyed: null, addGreyed: null })
    expect(presetRow(breakOnOffer())).toMatchObject({ greyed: null, addGreyed: null })
  })

  it.each(underWay())('is greyed out during %s, with the tooltip saying why, + Preset too', (_name, state, words) => {
    expect(presetRow(state)).toMatchObject({ greyed: words, addGreyed: words })
  })

  it('with 8 presets, + Preset says "You can have up to 8 presets." when ready, with a break on offer, and even during a run (D-96)', () => {
    const eight = createTimerState(presetsUpTo(SCREEN_MAX_PRESETS))
    expect(presetRow(eight)).toMatchObject({ greyed: null, addGreyed: 'You can have up to 8 presets.' })
    expect(presetRow(breakOnOffer(eight))).toMatchObject({ greyed: null, addGreyed: 'You can have up to 8 presets.' })
    const running = ok(startTimer(eight, ctx(at(0))))
    expect(presetRow(running)).toMatchObject({ greyed: PRESET_WORDS.focusUnderWay, addGreyed: 'You can have up to 8 presets.' })
    // The timer itself allows 12 since slice R1: the screen still stops at its own limit (P6, D-151).
    expect([SCREEN_MAX_PRESETS, MAX_PRESETS]).toEqual([8, 12])
    expect(presetRow(createTimerState(presetsUpTo(9)))).toMatchObject({ addGreyed: 'You can have up to 8 presets.' })
    // With 7, + Preset works.
    expect(presetRow(createTimerState(presetsUpTo(7)))).toMatchObject({ addGreyed: null })
  })
})

describe('pressing a chip (D-90)', () => {
  it('switches to an active chip at once, announced; it is a step, so focus goes to Start/Pause (D-99)', () => {
    expect(last(READY, { type: 'chip', presetId: DEEP_WORK.id })).toEqual({
      editor: null,
      command: { type: 'switch', presetId: DEEP_WORK.id, announcement: 'Deep work selected' },
      focus: 'primary',
    })
    // With a break on offer too, and back again.
    const deepWork = createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id)
    expect(last(breakOnOffer(deepWork), { type: 'chip', presetId: POMODORO_ID })).toEqual({
      editor: null,
      command: { type: 'switch', presetId: POMODORO_ID, announcement: 'Pomodoro selected' },
      focus: 'primary',
    })
  })

  it('the chip already selected changes nothing and leaves focus where it is; neither does a preset that is not in use', () => {
    expect(last(READY, { type: 'chip', presetId: POMODORO_ID })).toEqual({ editor: null, command: null, focus: null })
    expect(last(breakOnOffer(), { type: 'chip', presetId: POMODORO_ID })).toEqual({ editor: null, command: null, focus: null })
    expect(last(READY, { type: 'chip', presetId: NEW_ID })).toEqual({ editor: null, command: null, focus: null })
  })

  it.each(underWay())('a click or Enter on a greyed chip, pencil or + Preset during %s does nothing', (_name, state) => {
    for (const event of [{ type: 'chip', presetId: DEEP_WORK.id }, { type: 'open_edit' }, { type: 'open_new' }] as const) {
      expect(last(state, event)).toEqual({ editor: null, command: null, focus: null })
    }
  })

  it('a greyed chip that the screen did press anyway: the timer logic refuses, and nothing changes (D-90)', () => {
    const clock = { now: at(0) }
    const store = createTimerStore(() => ctx(clock.now))
    store.load(null, POMODORO_AND_DEEP_WORK)
    store.act('start')
    clock.now = at(1)
    const before = store.getSnapshot()
    expect(runPresetCommand(store, { type: 'switch', presetId: DEEP_WORK.id, announcement: 'Deep work selected' })).toBe(
      PRESET_WORDS.focusUnderWay,
    )
    // Not announced as selected: the store reads out why it was refused instead.
    expect(store.getSnapshot().announcement).toBe(PRESET_WORDS.focusUnderWay)
    expect(runPresetCommand(store, { type: 'delete', presetId: POMODORO_ID })).toBe(PRESET_WORDS.focusUnderWay)
    expect(store.getSnapshot().state).toBe(before.state)
    expect(store.getSnapshot().view).toMatchObject({ status: 'running', plannedMinutes: 25 })
  })

  it('an applied switch is read out from the timer’s status region: "Deep work selected", replacing the last announcement (D-99)', () => {
    const clock = { now: at(0) }
    const store = createTimerStore(() => ctx(clock.now))
    store.load(null, POMODORO_AND_DEEP_WORK)
    store.act('start')
    clock.now = at(20)
    store.act('stop')
    expect(store.getSnapshot().announcement).toBe('Focus session stopped. Short break ready to start.')

    const step = presetStep(null, { type: 'chip', presetId: DEEP_WORK.id }, store.getSnapshot().state)
    expect(runPresetCommand(store, step.command)).toBeNull()
    expect(store.getSnapshot()).toMatchObject({ announcement: 'Deep work selected', state: { presetId: DEEP_WORK.id } })

    // The next change of state replaces it, as before.
    store.act('start')
    expect(store.getSnapshot().announcement).toBe('Short break started.')
  })

  it('with a break on offer, switching works the break out again: the long break once the count reaches the new "long break after" (D-90)', () => {
    const clock = { now: at(0) }
    const store = createTimerStore(() => ctx(clock.now))
    store.load(null, POMODORO_AND_DEEP_WORK)
    store.act('start')
    clock.now = at(25)
    store.tick()
    store.act('skip')
    store.act('start')
    clock.now = at(50)
    store.tick()
    // Two sessions done on Pomodoro (long break after 4): a short break on offer.
    expect(store.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle' })
    expect(presetRow(store.getSnapshot().state).greyed).toBeNull()

    const step = presetStep(null, { type: 'chip', presetId: DEEP_WORK.id }, store.getSnapshot().state)
    expect(runPresetCommand(store, step.command)).toBeNull()
    // Deep work has a long break after 2: the offered break becomes its 20-minute long break.
    expect(store.getSnapshot().view).toMatchObject({ mode: 'long_break', status: 'idle', plannedMinutes: 20 })

    store.act('start')
    expect(presetRow(store.getSnapshot().state).greyed).toBe(PRESET_WORDS.breakUnderWay)
  })
})

describe('opening the editor (D-92, D-98)', () => {
  it('the pencil opens "Edit preset" with the selected preset filled in; focus to the name, its text selected', () => {
    expect(last(createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id), { type: 'open_edit' })).toEqual({
      editor: {
        editing: DEEP_WORK.id,
        form: { name: 'Deep work', focusMinutes: '50', shortBreakMinutes: '10', longBreakMinutes: '20', longBreakAfter: '2' },
        errors: {},
        alert: '',
        confirmingDelete: false,
      },
      command: null,
      focus: 'name',
    })
  })

  it('+ Preset opens "New preset" with an empty name and 25 / 5 / 15 after 4; focus to the name', () => {
    expect(NEW_PRESET_FORM).toEqual({ name: '', focusMinutes: '25', shortBreakMinutes: '5', longBreakMinutes: '15', longBreakAfter: '4' })
    expect(last(READY, { type: 'open_new' })).toEqual({
      editor: { editing: null, form: NEW_PRESET_FORM, errors: {}, alert: '', confirmingDelete: false },
      command: null,
      focus: 'name',
    })
  })

  it('New preset fills in the defaults even after Pomodoro was edited, not the stored Pomodoro’s lengths (D-98)', () => {
    const longer = { name: 'Pomodoro', focusMinutes: 30, shortBreakMinutes: 6, longBreakMinutes: 20, longBreakAfter: 3 }
    const edited = ok(editPreset(createTimerState(ONLY_POMODORO), POMODORO_ID, longer, ctx(at(0))))
    expect(edited.preset).toEqual({ focusMinutes: 30, shortBreakMinutes: 6, longBreakMinutes: 20, longBreakAfter: 3 })
    expect(last(edited, { type: 'open_new' }).editor?.form).toEqual({
      name: '',
      focusMinutes: '25',
      shortBreakMinutes: '5',
      longBreakMinutes: '15',
      longBreakAfter: '4',
    })
  })

  it('+ Preset at 8 presets opens nothing', () => {
    expect(last(createTimerState(presetsUpTo(SCREEN_MAX_PRESETS)), { type: 'open_new' })).toEqual({ editor: null, command: null, focus: null })
  })

  it('a second open while it is open changes nothing; neither does a chip under it', () => {
    const steps = run(READY, { type: 'open_edit' }, typed('name', 'Classic'), { type: 'open_new' }, { type: 'chip', presetId: DEEP_WORK.id })
    expect(steps[2]).toEqual({ editor: steps[1].editor, command: null, focus: null })
    expect(steps[3]).toEqual({ editor: steps[1].editor, command: null, focus: null })
  })
})

describe('saving (D-91, D-92, D-99)', () => {
  it('a new preset: added with the name trimmed and the numbers read; the editor closes and focus goes to Start/Pause', () => {
    const result = last(READY, { type: 'open_new' }, ...typedForm({ name: '  Reading ', focusMinutes: ' 40 ', shortBreakMinutes: '8' }), {
      type: 'save',
    })
    expect(result).toEqual({
      editor: null,
      command: {
        type: 'add',
        draft: { name: 'Reading', focusMinutes: 40, shortBreakMinutes: 8, longBreakMinutes: 15, longBreakAfter: 4 },
      },
      focus: 'primary',
    })
  })

  it('an edit: saved to the preset it opened on; focus goes to Start/Pause', () => {
    const result = last(READY, { type: 'open_edit' }, typed('focusMinutes', '30'), { type: 'save' })
    expect(result).toEqual({
      editor: null,
      command: { type: 'edit', presetId: POMODORO_ID, draft: { name: 'Pomodoro', focusMinutes: 30, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakAfter: 4 } },
      focus: 'primary',
    })
  })

  it.each([
    { field: 'name', text: '', message: 'Enter a name' },
    { field: 'name', text: '   ', message: 'Enter a name' },
    { field: 'name', text: 'x'.repeat(25), message: 'At most 24 characters' },
    { field: 'name', text: 'deep WORK', message: 'You already have a preset with this name' },
    { field: 'focusMinutes', text: '14', message: 'At least 15 min' },
    { field: 'focusMinutes', text: '181', message: 'At most 180 min' },
    { field: 'focusMinutes', text: '25.5', message: 'Whole minutes only' },
    { field: 'focusMinutes', text: '', message: 'Enter a number' },
    { field: 'shortBreakMinutes', text: '0', message: 'At least 1 min' },
    { field: 'shortBreakMinutes', text: '31', message: 'At most 30 min' },
    { field: 'longBreakMinutes', text: '4', message: 'At least 5 min' },
    { field: 'longBreakMinutes', text: '61', message: 'At most 60 min' },
    { field: 'longBreakMinutes', text: 'ten', message: 'Whole minutes only' },
    { field: 'longBreakAfter', text: '1', message: 'At least 2 sessions' },
    { field: 'longBreakAfter', text: '9', message: 'At most 8 sessions' },
    { field: 'longBreakAfter', text: '2.5', message: 'Whole numbers only' },
    { field: 'longBreakAfter', text: ' ', message: 'Enter a number' },
  ] as const)('$field "$text": nothing is saved; "$message" shows under that field, and focus goes to it', ({ field, text, message }) => {
    const result = last(READY, { type: 'open_new' }, ...typedForm({ name: 'Reading', [field]: text }), { type: 'save' })
    expect(result.command).toBeNull()
    expect(result.focus).toBe(field)
    expect(result.editor?.errors).toEqual({ [field]: message })
  })

  it('with several values to fix: each message under its own field; focus to the first in the editor’s order, and that one is announced', () => {
    const result = last(READY, { type: 'open_new' }, ...typedForm({ longBreakAfter: '9', shortBreakMinutes: '0' }), { type: 'save' })
    expect(result.command).toBeNull()
    expect(result.editor?.errors).toEqual({ name: 'Enter a name', shortBreakMinutes: 'At least 1 min', longBreakAfter: 'At most 8 sessions' })
    expect(result.focus).toBe('name')
    expect(result.editor?.alert).toBe('Name: Enter a name')

    const lengthsOnly = last(READY, { type: 'open_new' }, ...typedForm({ name: 'Reading', longBreakAfter: '9', longBreakMinutes: '4' }), {
      type: 'save',
    })
    expect(lengthsOnly.focus).toBe('longBreakMinutes')
    expect(lengthsOnly.editor?.alert).toBe('Long break: At least 5 min')
  })

  it('typing in a field takes its message away (the others stay) and stops announcing', () => {
    const steps = run(READY, { type: 'open_new' }, typed('focusMinutes', '14'), { type: 'save' }, typed('focusMinutes', '15'))
    expect(steps[2].editor?.errors).toEqual({ name: 'Enter a name', focusMinutes: 'At least 15 min' })
    expect(steps[3].editor).toMatchObject({ errors: { name: 'Enter a name' }, alert: '', form: { focusMinutes: '15' } })
  })

  it('renaming a preset to another case of its own name is allowed; another preset’s name in any case is not (D-91)', () => {
    const state = createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id)
    expect(last(state, { type: 'open_edit' }, typed('name', 'DEEP WORK'), { type: 'save' }).command).toEqual({
      type: 'edit',
      presetId: DEEP_WORK.id,
      draft: { name: 'DEEP WORK', ...DEEP_WORK_LENGTHS },
    })
    const clash = last(state, { type: 'open_edit' }, typed('name', 'pOMODORO'), { type: 'save' })
    expect(clash).toMatchObject({ command: null, focus: 'name', editor: { errors: { name: 'You already have a preset with this name' } } })
  })

  it('a deleted preset’s name is free again', () => {
    const old = { ...presetRecord('9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', 'Reading', DEEP_WORK_LENGTHS, 2), deleted: true }
    const result = last(createTimerState([POMODORO_PRESET, old]), { type: 'open_new' }, typed('name', 'reading'), { type: 'save' })
    expect(result.command).toMatchObject({ type: 'add', draft: { name: 'reading' } })
  })
})

describe('closing without saving (D-92, D-99)', () => {
  it.each([
    { opener: 'pencil', open: { type: 'open_edit' } },
    { opener: 'add_preset', open: { type: 'open_new' } },
  ] as const)('Cancel or Esc changes nothing, even with valid values typed, and focus goes back to the $opener', ({ opener, open }) => {
    for (const close of [{ type: 'cancel' }, { type: 'escape' }] as const) {
      expect(last(READY, open, ...typedForm({ name: 'Reading', focusMinutes: '40' }), close)).toEqual({
        editor: null,
        command: null,
        focus: opener,
      })
    }
  })

  it('a press outside changes nothing and leaves focus where it landed, also while the delete confirmation shows', () => {
    expect(last(READY, { type: 'open_edit' }, typed('focusMinutes', '40'), { type: 'dismiss' })).toEqual({ editor: null, command: null, focus: null })
    expect(last(READY, { type: 'open_edit' }, { type: 'ask_delete' }, { type: 'dismiss' })).toEqual({ editor: null, command: null, focus: null })
  })

  it('the editor closes if presets can no longer change, or the preset it edits is gone', () => {
    const editor = last(READY, { type: 'open_edit' }).editor
    expect(currentPresetEditor(editor, READY)).toBe(editor)
    const [[, running]] = underWay()
    expect(currentPresetEditor(editor, running)).toBeNull()
    const pomodoroGone = createTimerState([{ ...POMODORO_PRESET, deleted: true }, DEEP_WORK])
    expect(currentPresetEditor(editor, pomodoroGone)).toBeNull()
    expect(currentPresetEditor(null, READY)).toBeNull()
  })
})

describe('deleting (D-92, D-99)', () => {
  it('Delete preset asks first, with Keep focused', () => {
    expect(last(READY, { type: 'open_edit' }, { type: 'ask_delete' })).toMatchObject({
      editor: { confirmingDelete: true },
      command: null,
      focus: 'keep',
    })
  })

  it('is not offered for a new preset, or for the only preset', () => {
    const newOne = last(READY, { type: 'open_new' })
    expect(newOne.editor !== null && canDeletePreset(newOne.editor, READY)).toBe(false)
    expect(presetStep(newOne.editor, { type: 'ask_delete' }, READY)).toEqual({ editor: newOne.editor, command: null, focus: null })

    const only = createTimerState(ONLY_POMODORO)
    const onlyOne = last(only, { type: 'open_edit' })
    expect(onlyOne.editor !== null && canDeletePreset(onlyOne.editor, only)).toBe(false)
    expect(presetStep(onlyOne.editor, { type: 'ask_delete' }, only)).toEqual({ editor: onlyOne.editor, command: null, focus: null })

    const edit = last(READY, { type: 'open_edit' })
    expect(edit.editor !== null && canDeletePreset(edit.editor, READY)).toBe(true)
  })

  it('the editor’s title, Delete preset and question: "Edit preset" or "New preset", and "Delete Deep work?" only while it asks', () => {
    const state = createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id)
    const edit = last(state, { type: 'open_edit' }).editor
    const asking = last(state, { type: 'open_edit' }, { type: 'ask_delete' }).editor
    const fresh = last(state, { type: 'open_new' }).editor
    expect(edit && presetEditorView(edit, state)).toEqual({ title: 'Edit preset', canDelete: true, question: null })
    expect(asking && presetEditorView(asking, state)).toEqual({ title: 'Edit preset', canDelete: true, question: 'Delete Deep work?' })
    expect(fresh && presetEditorView(fresh, state)).toEqual({ title: 'New preset', canDelete: false, question: null })
  })

  it('Keep closes the question and goes back to Delete preset; nothing is deleted', () => {
    expect(last(READY, { type: 'open_edit' }, { type: 'ask_delete' }, { type: 'keep' })).toMatchObject({
      editor: { confirmingDelete: false },
      command: null,
      focus: 'delete_preset',
    })
  })

  it('Esc in the confirmation means Keep, not Cancel; a second Esc cancels the editor', () => {
    const steps = run(READY, { type: 'open_edit' }, typed('focusMinutes', '40'), { type: 'ask_delete' }, { type: 'escape' }, { type: 'escape' })
    expect(steps[3]).toEqual({ editor: { ...steps[2].editor, confirmingDelete: false }, command: null, focus: 'delete_preset' })
    expect(steps[4]).toEqual({ editor: null, command: null, focus: 'pencil' })
  })

  it('while the confirmation shows, the rest of the editor can’t be used: Enter in a field saves nothing, typing changes nothing', () => {
    const steps = run(READY, { type: 'open_edit' }, typed('focusMinutes', '40'), { type: 'ask_delete' }, { type: 'save' }, typed('name', 'X'))
    expect(steps[3]).toEqual({ editor: steps[2].editor, command: null, focus: null })
    expect(steps[4]).toEqual({ editor: steps[2].editor, command: null, focus: null })
  })

  it('Delete deletes the preset it opened on, and focus goes to Start/Pause', () => {
    expect(last(READY, { type: 'open_edit' }, { type: 'ask_delete' }, { type: 'confirm_delete' })).toEqual({
      editor: null,
      command: { type: 'delete', presetId: POMODORO_ID },
      focus: 'primary',
    })
  })

  it('Keep, Delete and confirm do nothing when no question is asked', () => {
    for (const event of [{ type: 'keep' }, { type: 'confirm_delete' }] as const) {
      const open = last(READY, { type: 'open_edit' })
      expect(presetStep(open.editor, event, READY)).toEqual({ editor: open.editor, command: null, focus: null })
      expect(presetStep(null, event, READY)).toEqual({ editor: null, command: null, focus: null })
    }
  })
})

describe('the editor and the timer, through the store (D-90, D-99)', () => {
  /** A loaded store on a clock, with `presets`. */
  function loadedStore(presets: readonly Preset[], selected?: string) {
    const clock = { now: at(0) }
    let ids = 0
    const store = createTimerStore(() => ({
      now: clock.now,
      timeZone: 'America/Toronto',
      newId: () => `7c1e4b2a-9d3f-4e8a-b6c5-0f2d1a3e5b${String(70 + (ids += 1))}`,
    }))
    store.load(null, presets)
    if (selected !== undefined) {
      expect(store.switchPreset(selected)).toBeNull()
    }
    return store
  }

  /** Runs events on the store as the screen does, from a closed editor; returns the last step. */
  function onStore(store: ReturnType<typeof loadedStore>, ...events: PresetEvent[]) {
    let editor: PresetEditor | null = null
    let result: ReturnType<typeof presetStep> = { editor: null, command: null, focus: null }
    for (const event of events) {
      result = presetStep(editor, event, store.getSnapshot().state)
      editor = result.editor
      expect(runPresetCommand(store, result.command)).toBeNull()
    }
    return result
  }

  it('saving the 8th preset selects it, greys out + Preset with its tooltip, and focus goes to Start/Pause', () => {
    const store = loadedStore(presetsUpTo(7))
    const result = onStore(store, { type: 'open_new' }, typed('name', 'Eighth'), { type: 'save' })
    expect(result.focus).toBe('primary')
    const { state } = store.getSnapshot()
    expect(presetsInUse(state.presets)).toHaveLength(SCREEN_MAX_PRESETS)
    expect(presetRow(state)).toMatchObject({ greyed: null, addGreyed: 'You can have up to 8 presets.' })
    expect(presetRow(state).chips.at(-1)).toMatchObject({ label: 'Eighth · 25 / 5', selected: true })
  })

  it('deleting the selected preset selects the first remaining one, which takes the pencil; focus goes to Start/Pause', () => {
    const store = loadedStore(POMODORO_AND_DEEP_WORK, POMODORO_ID)
    const result = onStore(store, { type: 'open_edit' }, { type: 'ask_delete' }, { type: 'confirm_delete' })
    expect(result.focus).toBe('primary')
    const { state, view } = store.getSnapshot()
    expect(presetRow(state).chips).toEqual([expect.objectContaining({ id: DEEP_WORK.id, selected: true, editName: 'Edit the Deep work preset' })])
    expect(view).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 50 })
  })

  it('saving the selected preset drops a one-off time edit, and the time shows the preset’s length, even when only the name changed (D-90)', () => {
    const store = loadedStore(POMODORO_AND_DEEP_WORK)
    store.editLength(40)
    expect(store.getSnapshot().view.plannedMinutes).toBe(40)
    onStore(store, { type: 'open_edit' }, typed('name', 'Classic'), { type: 'save' })
    expect(store.getSnapshot().view).toMatchObject({ plannedMinutes: 25, remainingSeconds: 25 * 60 })

    store.editLength(40)
    onStore(store, { type: 'open_edit' }, typed('focusMinutes', '30'), { type: 'save' })
    expect(store.getSnapshot().view).toMatchObject({ plannedMinutes: 30, remainingSeconds: 30 * 60 })
  })

  it('a new preset is selected after saving, and its length is ready to start', () => {
    const store = loadedStore(ONLY_POMODORO)
    onStore(store, { type: 'open_new' }, ...typedForm({ name: 'Reading', focusMinutes: '40' }), { type: 'save' })
    const { state, view } = store.getSnapshot()
    expect(presetRow(state).chips.map((chip) => [chip.label, chip.selected])).toEqual([
      ['Pomodoro · 25 / 5', false],
      ['Reading · 40 / 5', true],
    ])
    expect(view).toMatchObject({ plannedMinutes: 40 })
  })

  it('Cancel, Esc and a press outside leave the presets and the timer exactly as they were', () => {
    const store = loadedStore(POMODORO_AND_DEEP_WORK)
    const before = store.getSnapshot().state
    onStore(store, { type: 'open_edit' }, typed('focusMinutes', '40'), { type: 'cancel' })
    onStore(store, { type: 'open_new' }, typed('name', 'Reading'), { type: 'escape' })
    onStore(store, { type: 'open_edit' }, { type: 'ask_delete' }, { type: 'escape' }, { type: 'escape' })
    onStore(store, { type: 'open_edit' }, typed('name', 'Classic'), { type: 'dismiss' })
    expect(store.getSnapshot().state).toBe(before)
  })

  it('a run started meanwhile closes the editor, and a save from it would be refused (D-90)', () => {
    const store = loadedStore(POMODORO_AND_DEEP_WORK)
    const open = presetStep(null, { type: 'open_edit' }, store.getSnapshot().state)
    store.act('start')
    const save = presetStep(open.editor, { type: 'save' }, store.getSnapshot().state)
    expect(save).toEqual({ editor: null, command: null, focus: null })
    expect(store.editPreset(POMODORO_ID, { name: 'Classic', focusMinutes: 30, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakAfter: 4 })).toBe(
      PRESET_WORDS.focusUnderWay,
    )
  })
})
