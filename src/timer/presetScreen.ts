/**
 * The preset chips and the preset editor (spec 6.1; D-90, D-92, D-96 to
 * D-99): what the chip row shows, whether the editor is open and what it
 * holds, the delete confirmation, and where keyboard focus goes after each
 * step.
 *
 * A pure reducer, like timerScreen.ts, so these rules are tested here and the
 * screen stays thin (D-69): each user event gives the editor's next state,
 * the preset change to run, if any, and where focus goes. The screen renders
 * the state, runs the change on the timer store and moves focus. Every word
 * the chips and the editor show is here or in presets.ts.
 *
 * The greyed-out look is only the screen's half of D-90: a press on a greyed
 * control does nothing here, and the timer logic refuses the change anyway
 * (timer.ts), so nothing can get round the rule.
 */

import { POMODORO } from './defaults.ts'
import {
  type Preset,
  type PresetDraft,
  type PresetDraftErrors,
  type PresetDraftField,
  type PresetForm,
  PRESET_WORDS,
  presetInUse,
  presetsInUse,
  readPresetForm,
} from './presets.ts'
import { EDIT_WORDS } from './timeEdit.ts'
import { presetChangeRefusal, type TimerState } from './timer.ts'
import type { TimerStore } from './timerStore.ts'
import { LIMITS, type PresetField } from './validation.ts'

/**
 * The chip row adds no preset beyond this many (D-92, D-96), as its words say
 * (PRESET_WORDS.tooMany). The timer's own limit is higher, 12 (MAX_PRESETS,
 * D-151): this screen keeps its limit until its replacement in slice R5.
 */
export const SCREEN_MAX_PRESETS = 8

/** The words of the chip row and the editor (D-92, D-97, D-98). The messages are PRESET_WORDS'. */
export const PRESET_SCREEN_WORDS = {
  /** The chip row's group label. */
  group: 'Presets',
  /** The dashed chip at the end of the row, which opens a new preset: "+ Preset", the "+" hidden from screen readers. */
  addPresetSign: '+',
  addPreset: 'Preset',
  /** + Preset's accessible name, the title of the editor it opens (D-97). It contains the visible word, so speech control can say "click Preset". */
  addPresetName: 'New preset',
  /** The pencil's tooltip. Its accessible name says which preset it edits: editPresetName. */
  editTooltip: 'Edit preset',
  editTitle: 'Edit preset',
  newTitle: 'New preset',
  save: 'Save preset',
  cancel: EDIT_WORDS.cancel,
  deletePreset: 'Delete preset',
  keep: 'Keep',
  delete: 'Delete',
} as const

/** Each field's label in the editor, top to bottom (D-98). */
export const PRESET_FIELD_LABELS: { readonly [F in PresetDraftField]: string } = {
  name: 'Name',
  focusMinutes: 'Focus',
  shortBreakMinutes: 'Short break',
  longBreakMinutes: 'Long break',
  longBreakAfter: 'Long break after',
}

/** The unit beside each length (D-98): "min", or "sessions" for "long break after". */
export const PRESET_FIELD_UNITS: { readonly [F in PresetField]: string } = {
  focusMinutes: EDIT_WORDS.unit,
  shortBreakMinutes: EDIT_WORDS.unit,
  longBreakMinutes: EDIT_WORDS.unit,
  longBreakAfter: 'sessions',
}

/** The four lengths in the editor's 2×2 grid, in reading order. */
export const PRESET_LENGTH_FIELDS: readonly PresetField[] = ['focusMinutes', 'shortBreakMinutes', 'longBreakMinutes', 'longBreakAfter']

/** The editor's fields, top to bottom: the order "first invalid field" follows (D-99). */
const EDITOR_FIELDS: readonly PresetDraftField[] = ['name', ...PRESET_LENGTH_FIELDS]

/** The allowed range under a length (D-98): "15–180 min", "2–8 sessions". */
export function presetRangeText(field: PresetField): string {
  const { min, max } = LIMITS[field]
  return `${min}–${max} ${PRESET_FIELD_UNITS[field]}`
}

/** A chip's visible label (spec 6.1): "Pomodoro · 25 / 5". */
export function chipLabel(preset: Preset): string {
  return `${preset.name} · ${preset.focusMinutes} / ${preset.shortBreakMinutes}`
}

/**
 * A chip's accessible name (D-97): the preset's name first, then the lengths
 * in words, like Today's spoken total: "Pomodoro, 25 minute focus, 5 minute
 * break".
 */
export function chipName(preset: Preset): string {
  return `${preset.name}, ${preset.focusMinutes} minute focus, ${preset.shortBreakMinutes} minute break`
}

/** The pencil's accessible name (D-97): "Edit the Pomodoro preset". */
export function editPresetName(preset: Pick<Preset, 'name'>): string {
  return `Edit the ${preset.name} preset`
}

/**
 * What screen readers hear after a switch (D-99): "Deep work selected". Focus
 * leaves the chip after a switch, so the new selection is said out loud.
 */
export function selectedAnnouncement(preset: Pick<Preset, 'name'>): string {
  return `${preset.name} selected`
}

/** The delete confirmation's question (D-92): "Delete Deep work?". */
export function deleteQuestion(preset: Pick<Preset, 'name'>): string {
  return `Delete ${preset.name}?`
}

// --- The chip row (D-90, D-96, D-97) --------------------------------------

export interface PresetChip {
  readonly id: string
  /** "Pomodoro · 25 / 5". */
  readonly label: string
  /** "Pomodoro, 25 minute focus, 5 minute break". */
  readonly name: string
  /** The selected chip is dark, pressed, and carries the pencil. */
  readonly selected: boolean
  /** The pencil's accessible name, for the selected chip. */
  readonly editName: string
}

export interface PresetRowView {
  /** One chip per preset in use, in the order they were added. */
  readonly chips: readonly PresetChip[]
  /**
   * Why the chips and the pencil are greyed out (D-90), the words of their
   * tooltip, or null while they work: with a focus session ready to start or
   * a break on offer.
   */
  readonly greyed: string | null
  /**
   * Why + Preset is greyed out, or null while it works. With 8 presets it
   * says so even while a run is under way, because stopping wouldn't make
   * room (D-96).
   */
  readonly addGreyed: string | null
}

/** What the chip row shows for the timer as it is now. */
export function presetRow(state: TimerState): PresetRowView {
  const inUse = presetsInUse(state.presets)
  const greyed = presetChangeRefusal(state)
  return {
    chips: inUse.map((preset) => ({
      id: preset.id,
      label: chipLabel(preset),
      name: chipName(preset),
      selected: preset.id === state.presetId,
      editName: editPresetName(preset),
    })),
    greyed,
    addGreyed: inUse.length >= SCREEN_MAX_PRESETS ? PRESET_WORDS.tooMany : greyed,
  }
}

// --- The editor (D-92, D-98, D-99) -----------------------------------------

/** The preset editor while it is open. */
export interface PresetEditor {
  /** The preset being edited, or null for a new one (opened from + Preset). */
  readonly editing: string | null
  /** The fields as typed. */
  readonly form: PresetForm
  /** Each field's message after Save, until that field is typed in again. */
  readonly errors: PresetDraftErrors
  /**
   * What is read out after Save finds values to fix (D-99): the first field
   * and its message, "Name: Enter a name". Empty otherwise, so typing isn't
   * announced.
   */
  readonly alert: string
  /** "Delete Deep work?" is showing in place of the buttons, and the rest of the editor can't be used. */
  readonly confirmingDelete: boolean
}

export type PresetEvent =
  /** A press on a chip: Enter, Space on an active chip, or a click. */
  | { readonly type: 'chip'; readonly presetId: string }
  /** The pencil on the selected chip. */
  | { readonly type: 'open_edit' }
  /** + Preset. */
  | { readonly type: 'open_new' }
  | { readonly type: 'field'; readonly field: PresetDraftField; readonly text: string }
  /** Save preset, or Enter in a field. */
  | { readonly type: 'save' }
  | { readonly type: 'cancel' }
  /** Esc: Keep while the confirmation shows, otherwise Cancel (D-99). */
  | { readonly type: 'escape' }
  /** A press outside the editor. The editor swallows the click itself, so it does nothing else. */
  | { readonly type: 'dismiss' }
  /** Delete preset: asks first. */
  | { readonly type: 'ask_delete' }
  | { readonly type: 'keep' }
  | { readonly type: 'confirm_delete' }

/** A preset change for the timer store to run (D-90). */
export type PresetCommand =
  /** With what screen readers hear once it is applied (D-99). */
  | { readonly type: 'switch'; readonly presetId: string; readonly announcement: string }
  | { readonly type: 'add'; readonly draft: PresetDraft }
  | { readonly type: 'edit'; readonly presetId: string; readonly draft: PresetDraft }
  | { readonly type: 'delete'; readonly presetId: string }

/**
 * Where keyboard focus goes (D-99): a field (its text selected) when the
 * editor opens or Save finds a value to fix, Keep when the confirmation
 * opens, Delete preset after Keep, the pencil or + Preset (whichever opened
 * the editor) after Cancel or Esc, and Start/Pause after a chip switch, Save
 * or a confirmed Delete. The chip row counts as the timer's controls, so a
 * timer step also moves focus from it to Start/Pause (timerScreen.ts).
 */
export type PresetFocus = PresetDraftField | 'keep' | 'delete_preset' | 'pencil' | 'add_preset' | 'primary'

export interface PresetStep {
  readonly editor: PresetEditor | null
  readonly command: PresetCommand | null
  readonly focus: PresetFocus | null
}

/** The fields filled in with a preset's name and lengths. */
function formOf(preset: { readonly name: string } & PresetDraft): PresetForm {
  return {
    name: preset.name,
    focusMinutes: String(preset.focusMinutes),
    shortBreakMinutes: String(preset.shortBreakMinutes),
    longBreakMinutes: String(preset.longBreakMinutes),
    longBreakAfter: String(preset.longBreakAfter),
  }
}

/**
 * New preset: an empty name and Pomodoro's default lengths, 25 / 5 / 15
 * after 4, from the defaults rather than the stored Pomodoro, which may have
 * been edited (D-98).
 */
export const NEW_PRESET_FORM: PresetForm = Object.freeze(formOf({ name: '', ...POMODORO }))

/**
 * The editor as it stands with the timer now: it stays open only while
 * presets can change and the preset it edits is still in use. Neither
 * changes while it is open, since it covers the page; this keeps it from
 * outliving them if they ever do.
 */
export function currentPresetEditor(editor: PresetEditor | null, state: TimerState): PresetEditor | null {
  if (editor === null) {
    return null
  }
  if (presetChangeRefusal(state) !== null) {
    return null
  }
  if (editor.editing !== null && presetInUse(state.presets, editor.editing) === undefined) {
    return null
  }
  return editor
}

/** Whether the editor offers Delete preset (D-92): not for a new preset, and not for the only one. */
export function canDeletePreset(editor: PresetEditor, state: TimerState): boolean {
  return editor.editing !== null && presetsInUse(state.presets).length > 1
}

/** What the editor shows besides its fields (D-92, D-98). */
export interface PresetEditorView {
  /** "Edit preset" or "New preset". */
  readonly title: string
  /** It offers Delete preset. */
  readonly canDelete: boolean
  /** "Delete Deep work?" while the confirmation shows, otherwise null. */
  readonly question: string | null
}

export function presetEditorView(editor: PresetEditor, state: TimerState): PresetEditorView {
  const editing = editor.editing === null ? undefined : presetInUse(state.presets, editor.editing)
  return {
    title: editor.editing === null ? PRESET_SCREEN_WORDS.newTitle : PRESET_SCREEN_WORDS.editTitle,
    canDelete: canDeletePreset(editor, state),
    question: editor.confirmingDelete && editing !== undefined ? deleteQuestion(editing) : null,
  }
}

function step(editor: PresetEditor | null, command: PresetCommand | null = null, focus: PresetFocus | null = null): PresetStep {
  return { editor, command, focus }
}

/** Where focus goes back to when the editor closes without a change. */
function opener(editor: PresetEditor): PresetFocus {
  return editor.editing === null ? 'add_preset' : 'pencil'
}

function onSave(editor: PresetEditor, state: TimerState): PresetStep {
  const read = readPresetForm(editor.form, state.presets, editor.editing)
  if (!read.ok) {
    // Never saved: the editor stays open, each message under its field, and focus goes to the first one to fix.
    const first = EDITOR_FIELDS.find((field) => read.errors[field] !== undefined) ?? 'name'
    const alert = `${PRESET_FIELD_LABELS[first]}: ${read.errors[first] ?? ''}`
    return step({ ...editor, errors: read.errors, alert }, null, first)
  }
  const command: PresetCommand =
    editor.editing === null
      ? { type: 'add', draft: read.value }
      : { type: 'edit', presetId: editor.editing, draft: read.value }
  // Saving resets the ready timer (D-90), so the next Space starts the new length (D-99).
  return step(null, command, 'primary')
}

/**
 * The editor's next state after a user event, the preset change to run and
 * where focus goes. A press on a greyed-out chip, pencil or + Preset does
 * nothing (D-96); the timer logic refuses it too.
 */
export function presetStep(previous: PresetEditor | null, event: PresetEvent, state: TimerState): PresetStep {
  const editor = currentPresetEditor(previous, state)
  const row = presetRow(state)
  switch (event.type) {
    case 'chip': {
      // The chips are under the editor while it is open.
      if (editor !== null || row.greyed !== null) {
        return step(editor)
      }
      // The chip already selected changes nothing, and focus stays where it is.
      const chosen = presetInUse(state.presets, event.presetId)
      if (chosen === undefined || chosen.id === state.presetId) {
        return step(editor)
      }
      // Switching applies at once (D-90) and is a step: focus to Start/Pause, so
      // the next Space starts the new length, never another switch (D-99).
      return step(editor, { type: 'switch', presetId: chosen.id, announcement: selectedAnnouncement(chosen) }, 'primary')
    }
    case 'open_edit': {
      const selected = presetInUse(state.presets, state.presetId)
      if (editor !== null || row.greyed !== null || selected === undefined) {
        return step(editor)
      }
      return step({ editing: selected.id, form: formOf(selected), errors: {}, alert: '', confirmingDelete: false }, null, 'name')
    }
    case 'open_new':
      if (editor !== null || row.addGreyed !== null) {
        return step(editor)
      }
      return step({ editing: null, form: NEW_PRESET_FORM, errors: {}, alert: '', confirmingDelete: false }, null, 'name')
    case 'field': {
      if (editor === null || editor.confirmingDelete) {
        return step(editor)
      }
      // Typing in a field takes its message away, until the next Save.
      const { [event.field]: _cleared, ...errors } = editor.errors
      return step({ ...editor, form: { ...editor.form, [event.field]: event.text }, errors, alert: '' })
    }
    case 'save':
      // While the confirmation shows, the rest of the editor can't be used: Enter saves nothing (D-99).
      return editor === null || editor.confirmingDelete ? step(editor) : onSave(editor, state)
    case 'cancel':
      return editor === null ? step(editor) : step(null, null, opener(editor))
    case 'escape':
      if (editor === null) {
        return step(editor)
      }
      // Esc in the confirmation means Keep; a second Esc cancels the editor (D-99).
      return editor.confirmingDelete ? step({ ...editor, confirmingDelete: false }, null, 'delete_preset') : step(null, null, opener(editor))
    case 'dismiss':
      // No change, and focus stays where the press put it.
      return step(null)
    case 'ask_delete':
      if (editor === null || editor.confirmingDelete || !canDeletePreset(editor, state)) {
        return step(editor)
      }
      // Keep has focus, so a stray Enter or Space is safe (D-92).
      return step({ ...editor, confirmingDelete: true }, null, 'keep')
    case 'keep':
      return editor?.confirmingDelete === true ? step({ ...editor, confirmingDelete: false }, null, 'delete_preset') : step(editor)
    case 'confirm_delete':
      if (editor?.confirmingDelete !== true || editor.editing === null) {
        return step(editor)
      }
      // The selected preset may change and the pencil may go: focus to Start/Pause (D-99).
      return step(null, { type: 'delete', presetId: editor.editing }, 'primary')
  }
}

/**
 * Runs a step's preset change, if any, on the store. Returns why the timer
 * logic refused it (D-90), or null when it was applied or there was none. An
 * applied switch is announced (D-99); a refused one is announced by the
 * store with the reason, like any refused step.
 */
export function runPresetCommand(
  store: Pick<TimerStore, 'switchPreset' | 'addPreset' | 'editPreset' | 'deletePreset' | 'announce'>,
  command: PresetCommand | null,
): string | null {
  switch (command?.type) {
    case undefined:
      return null
    case 'switch': {
      const refusal = store.switchPreset(command.presetId)
      if (refusal === null) {
        store.announce(command.announcement)
      }
      return refusal
    }
    case 'add':
      return store.addPreset(command.draft)
    case 'edit':
      return store.editPreset(command.presetId, command.draft)
    case 'delete':
      return store.deletePreset(command.presetId)
  }
}
