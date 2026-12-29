/**
 * The list of presets, one of them being changed in its place, and "Just this
 * once" under the clock (handoff 4.3, spec 6.1; D-150, D-177, D-195): what is
 * open, what is being typed, what each press does to the presets and the
 * timer, where keyboard focus goes, and every word shown or read out.
 *
 * A pure reducer, like taskName.ts and tagPicker.ts, so these rules are tested
 * here and the screen stays thin (D-69): each event gives the next state, the
 * changes to run on the timer store, in order, and where focus goes.
 *
 * Changes count at once, with no Save. A field only holds back what can't be
 * stored: an empty or taken name, and a number outside its limits. Those wait
 * until the field is finished, by leaving it, Enter, or anything that takes it
 * away (TimerStore.holdField).
 */

import { formatTotal, spokenTotal } from '../stats/today.ts'
import { trimName } from './names.ts'
import { lengthsOf, MAX_PRESETS, type Preset, type PresetDraft, presetInUse, presetNamed, presetsInUse } from './presets.ts'
import { nameKey } from './taskName.ts'
import { presetChangeRefusal, type TimerState } from './timer.ts'
import type { TimerStore } from './timerStore.ts'
import { takeTagName } from './typedText.ts'
import { LIMITS, plannedLengthRange, type PresetField, type PresetLengths, type TimerMode } from './validation.ts'

export const PRESET_LIST_WORDS = {
  /** On the card in place of the preset's name while such a length is set, and the box's own title. */
  justOnce: 'Just this once',
  /** The box's field, for screen readers. */
  justOnceField: 'Minutes, just this once',
  /** The list, for screen readers, and the group of its rows. */
  list: 'Presets',
  names: 'Preset',
  /** The field with the name of the preset being changed. */
  nameField: 'Preset name',
  add: 'New preset',
  /** The pencil's tooltip. Its spoken name has the preset's too (changeName). */
  change: 'Change',
  /** The arrow back to the list: its tooltip, and its spoken name. */
  back: 'Back',
  backName: 'Back to your presets',
  /** The trash can's name and tooltip (D-194). */
  delete: 'Delete this preset',
  minutes: 'min',
  /** The list, in place of everything else, while the presets can't be read. */
  unread: "Presets can't be changed right now.",
  opened: 'Presets open',
  closed: 'Presets closed',
  /** The last button of the menu in distraction-free: to the presets on Today (D-188). */
  edit: 'Edit',
} as const

// --- The numbers -------------------------------------------------------------

/** The four numbers, in the order they are shown (handoff 4.3). */
export const NUMBER_FIELDS: readonly PresetField[] = ['focusMinutes', 'shortBreakMinutes', 'longBreakAfter', 'longBreakMinutes']

/** What each number is called, and its minus and plus. */
const NUMBER_WORDS: { readonly [F in PresetField]: { readonly label: string; readonly less: string; readonly more: string } } = {
  focusMinutes: { label: 'Focus', less: 'Less focus time', more: 'More focus time' },
  shortBreakMinutes: { label: 'Short break', less: 'Shorter break', more: 'Longer break' },
  longBreakAfter: { label: 'Sessions', less: 'Fewer sessions', more: 'More sessions' },
  longBreakMinutes: { label: 'Long break', less: 'Shorter long break', more: 'Longer long break' },
}

export interface Limits {
  readonly min: number
  readonly max: number
}

/** `value`, or the limit nearest to it: 14 minutes of focus becomes 15, 181 becomes 180. */
export function heldTo({ min, max }: Limits, value: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Minus or plus on minutes: the next multiple of 5, or 1 less or more below 5. */
export function nextMinutes(minutes: number, by: 1 | -1): number {
  if (by === 1) {
    return minutes < 5 ? minutes + 1 : (Math.floor(minutes / 5) + 1) * 5
  }
  return minutes <= 5 ? minutes - 1 : (Math.ceil(minutes / 5) - 1) * 5
}

/** Minus or plus on one of the numbers. It stops at the limits. */
export function nextNumber(field: PresetField, value: number, by: 1 | -1): number {
  return heldTo(LIMITS[field], field === 'longBreakAfter' ? value + by : nextMinutes(value, by))
}

/** No number here has more digits than this. */
const MAX_DIGITS = 3

/** What a number's field keeps of what was typed or pasted: its digits. */
export function typedDigits(text: string): string {
  return text.replace(/[^0-9]/g, '').slice(0, MAX_DIGITS)
}

const counted = (value: number, unit: string): string => `${value} ${unit}${value === 1 ? '' : 's'}`

/** What is read out after minus or plus: "30 minutes", "1 minute", "5 sessions". */
export function spokenNumber(field: PresetField, value: number): string {
  return counted(value, field === 'longBreakAfter' ? 'session' : 'minute')
}

/** The pencil's spoken name: "Change Pomodoro". */
export function changeName({ name }: Pick<Preset, 'name'>): string {
  return `${PRESET_LIST_WORDS.change} ${name}`
}

/** What a preset's row says after its name: "4 × 25 min". */
export function sessionsText({ longBreakAfter, focusMinutes }: Pick<PresetLengths, 'longBreakAfter' | 'focusMinutes'>): string {
  return `${longBreakAfter} × ${focusMinutes} ${PRESET_LIST_WORDS.minutes}`
}

/** The limits of a number, under the strip while you are in its field: "15 to 180 minutes.", "2 to 8 sessions.". */
export function limitsLine(field: PresetField): string {
  const { min, max } = LIMITS[field]
  return `${min} to ${max} ${field === 'longBreakAfter' ? 'sessions' : 'minutes'}.`
}

/** The limits under "Just this once": "15 to 180 minutes". */
export function onceLimits(mode: TimerMode): string {
  const { min, max } = plannedLengthRange(mode)
  return `${min} to ${max} minutes`
}

/** One full round, in minutes: every focus session, a short break between each two, and the long break. */
export function roundMinutes({ focusMinutes, shortBreakMinutes, longBreakMinutes, longBreakAfter }: PresetLengths): number {
  return longBreakAfter * focusMinutes + (longBreakAfter - 1) * shortBreakMinutes + longBreakMinutes
}

/**
 * What screen readers hear after a pick (D-99, D-177): "Deep work selected".
 * Focus leaves the list then, so the new preset is said out loud.
 */
export function selectedAnnouncement(preset: Pick<Preset, 'name'>): string {
  return `${preset.name} selected`
}

/** What screen readers hear after a move (D-177): "Short, 2 of 4". */
export function movedAnnouncement(preset: Pick<Preset, 'name'>, toIndex: number, count: number): string {
  return `${preset.name}, ${toIndex + 1} of ${count}`
}

/** The line under the strip: "2h 10m with breaks", read out as "2 hours 10 minutes with breaks". */
export function roundLine(lengths: PresetLengths): SpokenLine {
  const seconds = roundMinutes(lengths) * 60
  const line = (time: string): string => `${time} with breaks`
  return { text: line(formatTotal(seconds)), spoken: line(spokenTotal(seconds)) }
}

/** One full round to scale, for the strip: its focus sessions and breaks, in order. */
export function roundBlocks({ focusMinutes, shortBreakMinutes, longBreakMinutes, longBreakAfter }: PresetLengths): readonly RoundBlock[] {
  return Array.from({ length: longBreakAfter }, (_, index): readonly RoundBlock[] => [
    { kind: 'focus', minutes: focusMinutes },
    { kind: 'break', minutes: index === longBreakAfter - 1 ? longBreakMinutes : shortBreakMinutes },
  ]).flat()
}

export interface RoundBlock {
  readonly kind: 'focus' | 'break'
  readonly minutes: number
}

export interface SpokenLine {
  readonly text: string
  readonly spoken: string
}

// --- What is open, and what is being typed -----------------------------------

/** The field that the cursor is in, of the preset being changed. */
export type FieldEdit =
  | {
      readonly kind: 'name'
      readonly presetId: string
      /** As typed. What is stored is this without the spaces at its ends, unless it is empty or taken. */
      readonly text: string
      /** The name when you went into the field: what Esc puts back, and what an empty or taken one goes back to. */
      readonly before: string
    }
  | {
      readonly kind: PresetField
      readonly presetId: string
      /** The digits as typed. */
      readonly text: string
      readonly before: number
    }

/** Stands for the ID of the preset that New preset is about to add: the timer gives it one (currentPresets). */
export const JUST_ADDED = 'just added'

/** "Just this once" while it is open. */
export interface OnceEdit {
  /** The run it is for, and the preset in use when it opened. */
  readonly mode: TimerMode
  readonly presetId: string
  readonly text: string
  /** The length when it opened: what Esc puts back, marked as it was. */
  readonly before: { readonly minutes: number; readonly justOnce: boolean }
}

export interface PresetsState {
  /** The list is open. */
  readonly open: boolean
  /** The preset that shows in the list's place, to be changed, in use or not; or null: the list does. */
  readonly editing: string | null
  readonly field: FieldEdit | null
  readonly once: OnceEdit | null
}

export const PRESETS_CLOSED: PresetsState = Object.freeze({ open: false, editing: null, field: null, once: null })

/** What the presets go by. */
export interface PresetsContext {
  readonly state: TimerState
  /** The presets can't be read, so none can be changed (D-177). "Just this once" still works. */
  readonly unread: boolean
}

export type PresetsEvent =
  /** A press on the preset's name on the card, or E. */
  | { readonly type: 'toggle' }
  /** Esc outside a field: from one preset back to the list, and from the list to nothing. */
  | { readonly type: 'close' }
  /**
   * A press beside the list, which also does what it is on (D-195). `onStart`:
   * that is the main button, so the session is about to start with the preset
   * on the clock, a new one nobody touched included.
   */
  | { readonly type: 'press_beside'; readonly onStart: boolean }
  /** Tab went past either end of the list. */
  | { readonly type: 'left' }
  /** Another page opens, or the card leaves this one. No field that goes with it fires a blur. */
  | { readonly type: 'leave_page' }
  /** N, which opens the notes or closes them. Either way the list goes (D-195). */
  | { readonly type: 'notes_toggled' }
  /** The tag list opens on the card: it closes the presets (D-186). */
  | { readonly type: 'tag_list_opened' }
  /** A press on a preset's row. */
  | { readonly type: 'pick'; readonly presetId: string }
  /** A press on its pencil. */
  | { readonly type: 'change'; readonly presetId: string }
  /** The arrow back to the list. */
  | { readonly type: 'back' }
  | { readonly type: 'add' }
  /** The trash can: the preset being changed goes. */
  | { readonly type: 'delete' }
  /** The cursor is in the name of the preset being changed, or in one of its numbers. The browser says so again when the window comes back to the front. */
  | { readonly type: 'focus'; readonly field: 'name' | PresetField }
  | { readonly type: 'type'; readonly field: 'name' | PresetField; readonly text: string }
  /** Minus or plus, or Down or Up in the field. */
  | { readonly type: 'step'; readonly field: PresetField; readonly by: 1 | -1 }
  /** A row was dragged and let go at a place, counted from 0. It can be its own. */
  | { readonly type: 'drop'; readonly presetId: string; readonly toIndex: number }
  /** A drag ended with nothing moved: Esc, say. */
  | { readonly type: 'put_back'; readonly presetId: string }
  /** Alt with Up or Down on a row. */
  | { readonly type: 'move'; readonly presetId: string; readonly by: 1 | -1 }
  /** A press on the clock: opens "Just this once", or closes it, as a press anywhere else does. */
  | { readonly type: 'clock' }
  /**
   * The same in distraction-free, and E there (D-188): before a session "Just
   * this once" is one of the rows of a menu with the presets, which is open
   * whenever it is.
   */
  | { readonly type: 'menu' }
  /** A press on a preset in that menu. */
  | { readonly type: 'menu_pick'; readonly presetId: string }
  | { readonly type: 'once_type'; readonly text: string }
  | { readonly type: 'once_step'; readonly by: 1 | -1 }
  /** A press anywhere but on the box, or focus moving out of it: keeps the length and closes it. */
  | { readonly type: 'once_leave' }
  /** The cursor left the field: a click, Tab, or another window coming to the front, which leaves "Just this once" open. */
  | { readonly type: 'finish' }
  /** In a field, "Just this once" included. */
  | { readonly type: 'enter' }
  | { readonly type: 'escape' }

/** A change to run on the timer store. */
export type PresetsCommand =
  | { readonly type: 'pick'; readonly presetId: string; readonly announcement: string }
  | { readonly type: 'add' }
  | { readonly type: 'delete'; readonly presetId: string }
  | { readonly type: 'edit'; readonly presetId: string; readonly draft: PresetDraft }
  | { readonly type: 'move'; readonly presetId: string; readonly toIndex: number; readonly announcement: string }
  | { readonly type: 'drop_untouched' }
  | { readonly type: 'length'; readonly minutes: number; readonly justOnce?: boolean }
  | { readonly type: 'say'; readonly text: string }
  | { readonly type: 'name_taken'; readonly name: string }

/**
 * Where keyboard focus goes after an event (D-177, D-195): the main button, a
 * preset's row, or the row of the one in use (rowToFocus), the arrow back to
 * the list, the name of a preset just added, the box's field, or the clock.
 *
 * In distraction-free (D-188), `menu_preset` is the preset in use in the menu,
 * and `clock` what had focus before the menu opened.
 */
export type PresetsFocus = 'primary' | 'row_in_use' | { readonly row: string } | 'back' | 'name' | 'once' | 'clock' | 'menu_preset'

export interface PresetsStep {
  readonly presets: PresetsState
  readonly commands: readonly PresetsCommand[]
  readonly focus: PresetsFocus | null
}

/**
 * The presets as they stand with the timer now: open only while presets can
 * change, so a session that starts, in this window or the pop-out, closes them.
 * One preset shows in the list's place only while there is one: if it goes, by
 * a pick in the pop-out say, the list is back. A field is only ever one of that
 * preset's. And "Just this once" only until the run it is for starts or is
 * skipped, or another preset is picked in the pop-out, which ends such a length
 * (D-121, D-177).
 */
export function currentPresets(presets: PresetsState, state: TimerState): PresetsState {
  const open = presets.open && presetChangeRefusal(state) === null
  // The new one has its ID as soon as the timer has added it.
  const shown = presets.editing === JUST_ADDED ? (state.untouched?.id ?? JUST_ADDED) : presets.editing
  const isThere = shown === JUST_ADDED || (shown !== null && presetInUse(state.presets, shown) !== undefined)
  const editing = open && isThere ? shown : null
  const field = editing !== null && presets.field?.presetId === editing ? presets.field : null
  const waits = state.timer.countdown.status === 'idle' && state.timer.mode === presets.once?.mode && state.presetId === presets.once.presetId
  const once = waits ? presets.once : null
  const isSame = open === presets.open && editing === presets.editing && field === presets.field && once === presets.once
  return isSame ? presets : { open, editing, field, once }
}

/** The row that focus goes to: that preset's, or, if it is gone, the one in use. */
export function rowToFocus(focus: 'row_in_use' | { readonly row: string }, state: TimerState): string {
  return focus !== 'row_in_use' && presetInUse(state.presets, focus.row) !== undefined ? focus.row : state.presetId
}

const step = (presets: PresetsState, commands: readonly PresetsCommand[] = [], focus: PresetsFocus | null = null): PresetsStep => ({ presets, commands, focus })

/** The change that gives a preset another name or number, or none if it has it already. */
function changed(preset: Preset, change: Partial<PresetDraft>): readonly PresetsCommand[] {
  const draft: PresetDraft = { name: preset.name, ...lengthsOf(preset), ...change }
  const same = (Object.keys(change) as (keyof PresetDraft)[]).every((key) => preset[key] === draft[key])
  return same ? [] : [{ type: 'edit', presetId: preset.id, draft }]
}

/** What finishing the field changes: nothing typed that can't be stored stays (D-177). */
function finished(field: FieldEdit | null, state: TimerState): readonly PresetsCommand[] {
  const preset = field === null ? undefined : presetInUse(state.presets, field.presetId)
  if (field === null || preset === undefined) {
    return []
  }
  if (field.kind !== 'name') {
    return changed(preset, { [field.kind]: field.text === '' ? field.before : heldTo(LIMITS[field.kind], Number(field.text)) })
  }
  const name = trimName(field.text)
  const taken = name === '' ? undefined : presetNamed(state.presets, name, preset.id)
  if (taken !== undefined) {
    return [...changed(preset, { name: field.before }), { type: 'name_taken', name: taken.name }]
  }
  return changed(preset, { name: name === '' ? field.before : name })
}

/** What finishing "Just this once" changes: a number outside the limits is held to the nearest one, and an emptied field goes back. */
function finishedOnce(once: OnceEdit | null, { timer }: TimerState): readonly PresetsCommand[] {
  if (once === null) {
    return []
  }
  if (once.text === '') {
    return [{ type: 'length', ...once.before }]
  }
  const minutes = heldTo(plannedLengthRange(once.mode), Number(once.text))
  return minutes === timer.countdown.plannedMinutes ? [] : [{ type: 'length', minutes }]
}

/** What a key means in one of the numbers' fields, "Just this once" included, or null: the field's own. */
export function numberKey({ key, isComposing }: { readonly key: string; readonly isComposing: boolean }): 'enter' | 'escape' | 'more' | 'less' | null {
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    return key === 'ArrowUp' ? 'more' : 'less'
  }
  return nameKey({ key, isComposing })
}

/** The next state after an event, the changes to run and where focus goes. */
export function presetsStep(previous: PresetsState, event: PresetsEvent, { state, unread }: PresetsContext): PresetsStep {
  const presets = currentPresets(previous, state)
  const { open, editing, field, once } = presets
  // Finishes whatever is being typed, before anything that ends it.
  const finish = [...finished(field, state), ...finishedOnce(once, state)]
  // And a new preset nobody touched goes with the list, or on the way back to it.
  const andDrop: readonly PresetsCommand[] = [...finish, { type: 'drop_untouched' }]
  const list: PresetsState = { open: true, editing: null, field: null, once: null }

  switch (event.type) {
    case 'toggle':
      if (open) {
        return step(PRESETS_CLOSED, andDrop, 'primary')
      }
      // With the presets unread, focus is on the list itself, whose one line is read out with it.
      return presetChangeRefusal(state) !== null ? step(presets) : step(list, andDrop, 'row_in_use')
    case 'close':
    case 'back':
      if (editing !== null) {
        return step(list, andDrop, { row: editing })
      }
      return open && event.type === 'close' ? step(PRESETS_CLOSED, andDrop, 'primary') : step(presets)
    case 'press_beside':
      // The start is still to come, and has to find on the clock what you saw there.
      return open ? step(PRESETS_CLOSED, event.onStart ? finish : andDrop) : step(presets)
    case 'notes_toggled':
      return step(PRESETS_CLOSED, andDrop, open ? 'primary' : null)
    case 'left':
    case 'leave_page':
    case 'tag_list_opened':
      return step(PRESETS_CLOSED, andDrop)
    case 'once_leave':
      return once === null ? step(presets) : step({ ...presets, once: null }, finishedOnce(once, state))
    case 'clock':
    case 'menu': {
      if (once !== null) {
        return step({ ...presets, once: null }, finishedOnce(once, state), 'clock')
      }
      const { mode, countdown } = state.timer
      if (countdown.status !== 'idle') {
        return step(presets)
      }
      const minutes = countdown.plannedMinutes
      const justOnce = state.justOnce === true
      const hasPresets = event.type === 'menu' && mode === 'focus'
      return step(
        { ...PRESETS_CLOSED, once: { mode, presetId: state.presetId, text: String(minutes), before: { minutes, justOnce } } },
        [...(open ? andDrop : []), ...(hasPresets && unread ? [{ type: 'say', text: PRESET_LIST_WORDS.unread } as const] : [])],
        hasPresets && !unread && !justOnce ? 'menu_preset' : 'once',
      )
    }
    case 'menu_pick': {
      const picked = presetInUse(state.presets, event.presetId)
      // The preset in use too: that ends a length for just this once.
      return once === null || unread || picked === undefined ? step(presets) : step(PRESETS_CLOSED, [{ type: 'pick', presetId: picked.id, announcement: selectedAnnouncement(picked) }], 'primary')
    }
    case 'once_type': {
      if (once === null) {
        return step(presets)
      }
      const text = typedDigits(event.text)
      const minutes = Number(text)
      const counts = text !== '' && heldTo(plannedLengthRange(once.mode), minutes) === minutes
      return step({ ...presets, once: { ...once, text } }, counts ? [{ type: 'length', minutes }] : [])
    }
    case 'once_step': {
      if (once === null) {
        return step(presets)
      }
      const limits = plannedLengthRange(once.mode)
      const from = once.text === '' ? state.timer.countdown.plannedMinutes : heldTo(limits, Number(once.text))
      const minutes = heldTo(limits, nextMinutes(from, event.by))
      const changes: readonly PresetsCommand[] = [
        { type: 'length', minutes },
        { type: 'say', text: counted(minutes, 'minute') },
      ]
      return step({ ...presets, once: { ...once, text: String(minutes) } }, minutes === state.timer.countdown.plannedMinutes ? [] : changes)
    }
    case 'finish':
      if (once !== null) {
        const [change] = finishedOnce(once, state)
        const minutes = change?.type === 'length' ? change.minutes : state.timer.countdown.plannedMinutes
        return step({ ...presets, once: { ...once, text: String(minutes) } }, finishedOnce(once, state))
      }
      return step({ ...presets, field: null }, finish)
    case 'enter':
      if (once !== null) {
        return step(PRESETS_CLOSED, finish, 'primary')
      }
      // To the arrow back, so a phone's keyboard closes and the next Enter leads to the list.
      return field === null ? step(presets) : step({ ...presets, field: null }, finish, 'back')
    case 'escape':
      if (once !== null) {
        return step({ ...presets, once: null }, [{ type: 'length', ...once.before }], 'clock')
      }
      return field === null ? step(presets) : escaped(presets, field, state, andDrop)
    default:
      break
  }

  // Everything from here on is in the list itself, or on the one preset in its place.
  if (!open || unread) {
    return step(presets)
  }
  switch (event.type) {
    case 'pick': {
      const picked = presetInUse(state.presets, event.presetId)
      // The one in use too: that ends a length for just this once.
      return picked === undefined ? step(presets) : step(PRESETS_CLOSED, [...finish, { type: 'pick', presetId: picked.id, announcement: selectedAnnouncement(picked) }], 'primary')
    }
    case 'change':
      return presetInUse(state.presets, event.presetId) === undefined ? step(presets) : step({ ...list, editing: event.presetId }, finish, 'back')
    case 'add':
      return presetsInUse(state.presets).length >= MAX_PRESETS ? step(presets) : step({ ...list, editing: JUST_ADDED }, [...finish, { type: 'add' }], 'name')
    case 'put_back':
      return step(presets, [], { row: event.presetId })
    case 'drop':
      return step(presets, moveTo(event.presetId, event.toIndex, state), { row: event.presetId })
    case 'move': {
      const from = presetsInUse(state.presets).findIndex(({ id }) => id === event.presetId)
      // Focus stays on the row.
      return step(presets, moveTo(event.presetId, from + event.by, state))
    }
    default:
      break
  }

  const edited = editing === null ? undefined : presetInUse(state.presets, editing)
  if (edited === undefined) {
    return step(presets)
  }
  switch (event.type) {
    case 'delete':
      return presetsInUse(state.presets).length <= 1 ? step(presets) : step(list, [...finish, { type: 'delete', presetId: edited.id }], 'row_in_use')
    case 'focus':
      return field?.kind === event.field ? step(presets) : step({ ...presets, field: entered(event.field, edited) }, finished(field, state))
    case 'type': {
      const edit = field?.kind === event.field ? field : entered(event.field, edited)
      if (edit.kind === 'name') {
        const { text } = takeTagName(edit.text, event.text)
        const name = trimName(text)
        const waits = name === '' || presetNamed(state.presets, name, edited.id) !== undefined
        return step({ ...presets, field: { ...edit, text } }, waits ? [] : changed(edited, { name }))
      }
      const text = typedDigits(event.text)
      const waits = text === '' || heldTo(LIMITS[edit.kind], Number(text)) !== Number(text)
      return step({ ...presets, field: { ...edit, text } }, waits ? [] : changed(edited, { [edit.kind]: Number(text) }))
    }
    case 'step': {
      const typed = field?.kind === event.field && field.text !== '' ? heldTo(LIMITS[event.field], Number(field.text)) : edited[event.field]
      const value = nextNumber(event.field, typed, event.by)
      const next = field !== null && field.kind === event.field ? { ...presets, field: { ...field, text: String(value) } } : presets
      const changes = changed(edited, { [event.field]: value })
      return step(next, changes.length === 0 ? [] : [...changes, { type: 'say', text: spokenNumber(event.field, value) }])
    }
  }
}

/** Esc in a field: what you typed goes back and the cursor stays; with nothing to put back, it leads to the list (D-195). */
function escaped(presets: PresetsState, field: FieldEdit, state: TimerState, andDrop: readonly PresetsCommand[]): PresetsStep {
  const preset = presetInUse(state.presets, field.presetId)
  if (preset === undefined) {
    return step(presets)
  }
  const before = String(field.before)
  if (field.text === before && String(preset[field.kind]) === before) {
    return step({ ...presets, editing: null, field: null }, andDrop, { row: preset.id })
  }
  return step({ ...presets, field: { ...field, text: before } as FieldEdit }, changed(preset, { [field.kind]: field.before }))
}

/** The change that moves a preset to a place among those in use, or none if it is there already or there is no such place: the ends don't wrap around. */
function moveTo(presetId: string, toIndex: number, state: TimerState): readonly PresetsCommand[] {
  const inUse = presetsInUse(state.presets)
  const from = inUse.findIndex(({ id }) => id === presetId)
  return from === -1 || from === toIndex || toIndex < 0 || toIndex >= inUse.length
    ? []
    : [{ type: 'move', presetId, toIndex, announcement: movedAnnouncement(inUse[from], toIndex, inUse.length) }]
}

/** The field as it is when the cursor goes into it. */
function entered(field: 'name' | PresetField, preset: Preset): FieldEdit {
  return field === 'name'
    ? { kind: 'name', presetId: preset.id, text: preset.name, before: preset.name }
    : { kind: field, presetId: preset.id, text: String(preset[field]), before: preset[field] }
}

/** Runs a step's changes on the store, in order. A pick and a move are read out once they are applied. */
export function runPresetsCommands(
  store: Pick<
    TimerStore,
    'switchPreset' | 'newPreset' | 'deletePreset' | 'editPreset' | 'movePreset' | 'dropUntouched' | 'editLength' | 'announce' | 'sayNameTaken'
  >,
  commands: readonly PresetsCommand[],
): void {
  for (const command of commands) {
    switch (command.type) {
      case 'pick':
        if (store.switchPreset(command.presetId) === null) {
          store.announce(command.announcement)
        }
        break
      case 'add':
        store.newPreset()
        break
      case 'delete':
        store.deletePreset(command.presetId)
        break
      case 'edit':
        store.editPreset(command.presetId, command.draft)
        break
      case 'move':
        if (store.movePreset(command.presetId, command.toIndex) === null) {
          store.announce(command.announcement)
        }
        break
      case 'drop_untouched':
        store.dropUntouched()
        break
      case 'length':
        store.editLength(command.minutes, command.justOnce)
        break
      case 'say':
        store.announce(command.text)
        break
      case 'name_taken':
        store.sayNameTaken(command.name)
        break
    }
  }
}

// --- What the card and the list show -----------------------------------------

/** The preset's name on the card, after the sessions (handoff 4.2; D-195). */
export interface PresetButtonView {
  /** The preset in use, or "Just this once" while such a length is set. */
  readonly text: string
  /** Its spoken name: "Preset: Pomodoro". */
  readonly name: string
  /** What it holds, for screen readers: "Preset: 25 min focus, 5 min break, 15 min long break after 4 sessions (E)". */
  readonly description: string
}

export function presetButton(state: TimerState, shortcutsOn: boolean): PresetButtonView {
  const { preset } = state
  const text = state.justOnce === true ? PRESET_LIST_WORDS.justOnce : (presetInUse(state.presets, state.presetId)?.name ?? '')
  const lengths = `${preset.focusMinutes} min focus, ${preset.shortBreakMinutes} min break, ${preset.longBreakMinutes} min long break`
  return { text, name: `Preset: ${text}`, description: `Preset: ${lengths} after ${preset.longBreakAfter} sessions${shortcutsOn ? ' (E)' : ''}` }
}

/** A preset in the list. */
export interface PresetRow {
  readonly id: string
  readonly name: string
  /** "4 × 25 min". */
  readonly sessions: string
  /** It has the tick: the one in use, unless a length is set for just this once. */
  readonly ticked: boolean
}

export interface ListView {
  readonly rows: readonly PresetRow[]
  /** There is a New preset: not at 12. */
  readonly canAdd: boolean
}

/** What the list shows, or null while the presets can't be read: then it is one line. */
export function listView({ state, unread }: PresetsContext): ListView | null {
  if (unread) {
    return null
  }
  const inUse = presetsInUse(state.presets)
  return {
    rows: inUse.map((preset) => ({ id: preset.id, name: preset.name, sessions: sessionsText(preset), ticked: preset.id === state.presetId && state.justOnce !== true })),
    canAdd: inUse.length < MAX_PRESETS,
  }
}

export interface PresetNumber {
  readonly field: PresetField
  readonly label: string
  readonly text: string
  /** "min" after it, or nothing after the sessions. */
  readonly unit: string
  readonly less: { readonly name: string; readonly atLimit: boolean }
  readonly more: { readonly name: string; readonly atLimit: boolean }
}

/** One preset in the list's place. */
export interface OnePresetView {
  readonly id: string
  /** Its name, as typed so far. */
  readonly nameText: string
  /** There is a trash can: not with one left. */
  readonly canDelete: boolean
  readonly numbers: readonly PresetNumber[]
  readonly round: readonly RoundBlock[]
  /** How long a round takes, or the limits of the number you are in. */
  readonly line: SpokenLine
}

/** What the one preset being changed shows, or null: the list does. */
export function onePresetView({ editing, field }: PresetsState, { state, unread }: PresetsContext): OnePresetView | null {
  const preset = editing === null ? undefined : presetInUse(state.presets, editing)
  if (unread || preset === undefined) {
    return null
  }
  const limits = field === null || field.kind === 'name' ? null : limitsLine(field.kind)
  return {
    id: preset.id,
    nameText: field?.kind === 'name' ? field.text : preset.name,
    canDelete: presetsInUse(state.presets).length > 1,
    numbers: NUMBER_FIELDS.map((name) => {
      const { label, less, more } = NUMBER_WORDS[name]
      const { min, max } = LIMITS[name]
      return {
        field: name,
        label,
        text: field?.kind === name ? field.text : String(preset[name]),
        unit: name === 'longBreakAfter' ? '' : PRESET_LIST_WORDS.minutes,
        less: { name: less, atLimit: preset[name] <= min },
        more: { name: more, atLimit: preset[name] >= max },
      }
    }),
    round: roundBlocks(preset),
    line: limits === null ? roundLine(preset) : { text: limits, spoken: limits },
  }
}

/**
 * The next row for a key on the list, from the row at `index`, or from New
 * preset after the last (D-195), of `count` in all: it stops at the ends. Null
 * for any other key.
 */
export function nextRow({ key, altKey, ctrlKey, metaKey }: RowKey, index: number, count: number): number | null {
  if (altKey || ctrlKey || metaKey) {
    return null
  }
  switch (key) {
    case 'ArrowDown':
      return Math.min(count - 1, index + 1)
    case 'ArrowUp':
      return Math.max(0, index - 1)
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}

/** Which way Alt with Up or Down moves the row with focus (D-195), or null for any other key. */
export function moveKey({ key, altKey, ctrlKey, metaKey, shiftKey }: RowKey): 1 | -1 | null {
  if (!altKey || ctrlKey || metaKey || shiftKey || (key !== 'ArrowUp' && key !== 'ArrowDown')) {
    return null
  }
  return key === 'ArrowUp' ? -1 : 1
}

/** The parts of a keydown event that the list reads. */
export interface RowKey {
  readonly key: string
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly ctrlKey: boolean
  readonly metaKey: boolean
}

// --- The menu in distraction-free (D-188) --------------------------------------

export interface MenuPreset {
  readonly id: string
  readonly name: string
  /** "25 min, 5 min break". */
  readonly lengths: string
  /** It has the check: the one in use, unless a length is set for just this once. */
  readonly checked: boolean
  readonly inUse: boolean
}

export interface MenuView {
  readonly presets: readonly MenuPreset[]
  /** There is a New preset: not at 12. */
  readonly canAdd: boolean
}

/**
 * What the menu has beside "Just this once": the presets, New preset and Edit.
 * Null while the presets can't be read: then their one line takes the place of
 * all of that.
 */
export function menuView({ state, unread }: PresetsContext): MenuView | null {
  if (unread) {
    return null
  }
  const presets = presetsInUse(state.presets)
  return {
    presets: presets.map(({ id, name, focusMinutes, shortBreakMinutes }) => {
      const inUse = id === state.presetId
      return { id, name, lengths: `${focusMinutes} min, ${shortBreakMinutes} min break`, checked: inUse && state.justOnce !== true, inUse }
    }),
    canAdd: presets.length < MAX_PRESETS,
  }
}

/** Where Up or Down goes from a preset in the menu, of so many: it stops at the ends. */
export function nextInMenu(index: number, by: 1 | -1, count: number): number {
  return Math.min(count - 1, Math.max(0, index + by))
}
