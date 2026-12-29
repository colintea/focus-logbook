/**
 * The presets under the card, and "Just this once" under the clock (handoff
 * 4.3, spec 6.1; D-150, D-177): what is open, what is being typed, what each
 * press does to the presets and the timer, where keyboard focus goes, and
 * every word shown or read out.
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

export const PANEL_WORDS = {
  /** On the card in place of the preset's name while such a length is set, and the box's own title. */
  justOnce: 'Just this once',
  /** The box's field, for screen readers. */
  justOnceField: 'Minutes, just this once',
  /** The names' group label. */
  names: 'Preset',
  /** The field that is the name of the preset in use. */
  nameField: 'Preset name',
  add: 'New preset',
  /** The trash can's name and tooltip (D-194). */
  delete: 'Delete this preset',
  minutes: 'min',
  /** The panel, in place of everything else, while the presets can't be read. */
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
 * Focus leaves the name then, so the new preset is said out loud.
 */
export function selectedAnnouncement(preset: Pick<Preset, 'name'>): string {
  return `${preset.name} selected`
}

/** What screen readers hear after a move (D-177): "Short, 2 of 4". */
export function movedAnnouncement(preset: Pick<Preset, 'name'>, toIndex: number, count: number): string {
  return `${preset.name}, ${toIndex + 1} of ${count}`
}

/** The line under the strip: "4 sessions with breaks take 2h 10m.", read out as "... take 2 hours 10 minutes.". */
export function roundLine(lengths: PresetLengths): SpokenLine {
  const seconds = roundMinutes(lengths) * 60
  const line = (time: string): string => `${lengths.longBreakAfter} sessions with breaks take ${time}.`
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

/** The field of the panel that the cursor is in. */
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

/** "Just this once" while it is open. */
export interface OnceEdit {
  /** The run it is for, and the preset in use when it opened. */
  readonly mode: TimerMode
  readonly presetId: string
  readonly text: string
  /** The length when it opened: what Esc puts back, marked as it was. */
  readonly before: { readonly minutes: number; readonly justOnce: boolean }
}

export interface PanelState {
  /** The presets have slid out from under the card. */
  readonly open: boolean
  readonly field: FieldEdit | null
  readonly once: OnceEdit | null
}

export const PANEL_CLOSED: PanelState = Object.freeze({ open: false, field: null, once: null })

/** What the panel goes by. */
export interface PanelContext {
  readonly state: TimerState
  /** The presets can't be read, so none can be changed (D-177). "Just this once" still works. */
  readonly unread: boolean
}

export type PanelEvent =
  /** A press on the preset's name on the card, or E. */
  | { readonly type: 'toggle'; readonly by: 'press' | 'key' }
  /** Esc, with nothing else to close first. */
  | { readonly type: 'close' }
  /** Another page opens, or the card leaves this one. No field that goes with it fires a blur. */
  | { readonly type: 'leave_page' }
  /** The notes slide out: the two are never open together (D-178). */
  | { readonly type: 'notes_opened' }
  /** The tag list opens on the card: it closes the presets (D-186). */
  | { readonly type: 'tag_list_opened' }
  | { readonly type: 'pick'; readonly presetId: string }
  | { readonly type: 'add' }
  | { readonly type: 'delete' }
  /** The cursor is in the name of the preset in use, or in one of its numbers. The browser says so again when the window comes back to the front. */
  | { readonly type: 'focus'; readonly field: 'name' | PresetField }
  | { readonly type: 'type'; readonly field: 'name' | PresetField; readonly text: string }
  /** Minus or plus, or Down or Up in the field. */
  | { readonly type: 'step'; readonly field: PresetField; readonly by: 1 | -1 }
  /** A name was dragged and let go at a place, counted from 0. It can be its own. */
  | { readonly type: 'drop'; readonly presetId: string; readonly toIndex: number }
  /** A drag ended with nothing moved: Esc, say. */
  | { readonly type: 'put_back' }
  /** Alt with Left or Right on a name. */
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
export type PanelCommand =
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
 * Where keyboard focus goes after an event (D-177): the main button, the name
 * of a preset just added, the box's field, the clock or the preset's name on
 * the card. `preset_name_from_panel`: only if focus is in the panel, which E
 * and a press on the name close without moving focus from anywhere else.
 *
 * In distraction-free (D-188), `menu_preset` is the preset in use in the menu,
 * and `clock` what had focus before the menu opened.
 */
export type PanelFocus = 'primary' | 'name' | 'once' | 'clock' | 'menu_preset' | 'preset_name' | 'preset_name_from_panel'

export interface PanelStep {
  readonly panel: PanelState
  readonly commands: readonly PanelCommand[]
  readonly focus: PanelFocus | null
}

/**
 * The panel as it stands with the timer now: open only while presets can
 * change, so a session that starts, in this window or the pop-out, closes it;
 * a field only while its preset is the one in use; and "Just this once" only
 * until the run it is for starts or is skipped, or another preset is picked in
 * the pop-out, which ends such a length (D-121, D-177).
 */
export function currentPanel(panel: PanelState, state: TimerState): PanelState {
  const open = panel.open && presetChangeRefusal(state) === null
  const field = open && panel.field?.presetId === state.presetId ? panel.field : null
  const waits = state.timer.countdown.status === 'idle' && state.timer.mode === panel.once?.mode && state.presetId === panel.once.presetId
  const once = waits ? panel.once : null
  return open === panel.open && field === panel.field && once === panel.once ? panel : { open, field, once }
}

const step = (panel: PanelState, commands: readonly PanelCommand[] = [], focus: PanelFocus | null = null): PanelStep => ({ panel, commands, focus })

/** The change that gives a preset another name or number, or none if it has it already. */
function edited(preset: Preset, change: Partial<PresetDraft>): readonly PanelCommand[] {
  const draft: PresetDraft = { name: preset.name, ...lengthsOf(preset), ...change }
  const same = (Object.keys(change) as (keyof PresetDraft)[]).every((key) => preset[key] === draft[key])
  return same ? [] : [{ type: 'edit', presetId: preset.id, draft }]
}

/** What finishing the field changes: nothing typed that can't be stored stays (D-177). */
function finished(field: FieldEdit | null, state: TimerState): readonly PanelCommand[] {
  const preset = field === null ? undefined : presetInUse(state.presets, field.presetId)
  if (field === null || preset === undefined) {
    return []
  }
  if (field.kind !== 'name') {
    return edited(preset, { [field.kind]: field.text === '' ? field.before : heldTo(LIMITS[field.kind], Number(field.text)) })
  }
  const name = trimName(field.text)
  const taken = name === '' ? undefined : presetNamed(state.presets, name, preset.id)
  if (taken !== undefined) {
    return [...edited(preset, { name: field.before }), { type: 'name_taken', name: taken.name }]
  }
  return edited(preset, { name: name === '' ? field.before : name })
}

/** What finishing "Just this once" changes: a number outside the limits is held to the nearest one, and an emptied field goes back. */
function finishedOnce(once: OnceEdit | null, { timer }: TimerState): readonly PanelCommand[] {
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
export function panelStep(previous: PanelState, event: PanelEvent, { state, unread }: PanelContext): PanelStep {
  const panel = currentPanel(previous, state)
  const { open, field, once } = panel
  const closed: PanelState = { ...panel, field: null, once: null }
  const inUse = presetInUse(state.presets, state.presetId)
  // Finishes whatever is being typed, before anything that ends it.
  const finish = [...finished(field, state), ...finishedOnce(once, state)]

  switch (event.type) {
    case 'toggle':
    case 'close': {
      if (open) {
        const said: readonly PanelCommand[] = event.type === 'toggle' && event.by === 'key' ? [{ type: 'say', text: PANEL_WORDS.closed }] : []
        return step({ ...closed, open: false }, [...finish, { type: 'drop_untouched' }, ...said], event.type === 'close' ? 'preset_name' : 'preset_name_from_panel')
      }
      if (event.type === 'close' || presetChangeRefusal(state) !== null) {
        return step(panel)
      }
      const said = [...(event.by === 'key' ? [PANEL_WORDS.opened] : []), ...(unread ? [PANEL_WORDS.unread] : [])].join('. ')
      return step({ ...closed, open: true }, [...finish, ...(said === '' ? [] : [{ type: 'say', text: said } as const])])
    }
    case 'leave_page':
    case 'notes_opened':
    case 'tag_list_opened':
      return step(PANEL_CLOSED, [...finish, { type: 'drop_untouched' }])
    case 'once_leave':
      return once === null ? step(panel) : step({ ...panel, once: null }, finishedOnce(once, state))
    case 'clock':
    case 'menu': {
      if (once !== null) {
        return step({ ...panel, once: null }, finishedOnce(once, state), 'clock')
      }
      const { mode, countdown } = state.timer
      if (countdown.status !== 'idle') {
        return step(panel)
      }
      const minutes = countdown.plannedMinutes
      const justOnce = state.justOnce === true
      const hasPresets = event.type === 'menu' && mode === 'focus'
      return step(
        { ...closed, once: { mode, presetId: state.presetId, text: String(minutes), before: { minutes, justOnce } } },
        hasPresets && unread ? [...finish, { type: 'say', text: PANEL_WORDS.unread }] : finish,
        hasPresets && !unread && !justOnce ? 'menu_preset' : 'once',
      )
    }
    case 'menu_pick': {
      const picked = presetInUse(state.presets, event.presetId)
      // The preset in use too: that ends a length for just this once.
      return once === null || unread || picked === undefined ? step(panel) : step(closed, [{ type: 'pick', presetId: picked.id, announcement: selectedAnnouncement(picked) }], 'primary')
    }
    case 'once_type': {
      if (once === null) {
        return step(panel)
      }
      const text = typedDigits(event.text)
      const minutes = Number(text)
      const counts = text !== '' && heldTo(plannedLengthRange(once.mode), minutes) === minutes
      return step({ ...panel, once: { ...once, text } }, counts ? [{ type: 'length', minutes }] : [])
    }
    case 'once_step': {
      if (once === null) {
        return step(panel)
      }
      const limits = plannedLengthRange(once.mode)
      const from = once.text === '' ? state.timer.countdown.plannedMinutes : heldTo(limits, Number(once.text))
      const minutes = heldTo(limits, nextMinutes(from, event.by))
      const changes: readonly PanelCommand[] = [
        { type: 'length', minutes },
        { type: 'say', text: counted(minutes, 'minute') },
      ]
      return step({ ...panel, once: { ...once, text: String(minutes) } }, minutes === state.timer.countdown.plannedMinutes ? [] : changes)
    }
    case 'finish':
      if (once !== null) {
        const [change] = finishedOnce(once, state)
        const minutes = change?.type === 'length' ? change.minutes : state.timer.countdown.plannedMinutes
        return step({ ...panel, once: { ...once, text: String(minutes) } }, finishedOnce(once, state))
      }
      return step({ ...panel, field: null }, finish)
    case 'put_back':
      // A press on a name has taken focus from wherever it was (G7).
      return step(panel, [], 'primary')
    case 'enter':
      return once === null && field === null ? step(panel) : step(closed, finish, 'primary')
    case 'escape':
      if (once !== null) {
        return step({ ...panel, once: null }, [{ type: 'length', ...once.before }], 'clock')
      }
      if (field === null || inUse === undefined) {
        return step(panel)
      }
      return step({ ...panel, field: null }, edited(inUse, { [field.kind === 'name' ? 'name' : field.kind]: field.before }), 'primary')
    default:
      break
  }

  // Everything from here on is in the panel itself.
  if (!open || unread || inUse === undefined) {
    return step(panel)
  }
  switch (event.type) {
    case 'pick': {
      const picked = presetInUse(state.presets, event.presetId)
      return picked === undefined || picked === inUse
        ? step(panel)
        : step(closed, [...finish, { type: 'pick', presetId: picked.id, announcement: selectedAnnouncement(picked) }], 'primary')
    }
    case 'add':
      return step(closed, [...finish, { type: 'add' }], 'name')
    case 'delete':
      return presetsInUse(state.presets).length <= 1 ? step(panel) : step(closed, [...finish, { type: 'delete', presetId: inUse.id }], 'primary')
    case 'focus':
      return field?.kind === event.field ? step(panel) : step({ ...panel, field: entered(event.field, inUse) }, finished(field, state))
    case 'type': {
      const edit = field?.kind === event.field ? field : entered(event.field, inUse)
      if (edit.kind === 'name') {
        const { text } = takeTagName(edit.text, event.text)
        const name = trimName(text)
        const waits = name === '' || presetNamed(state.presets, name, inUse.id) !== undefined
        return step({ ...panel, field: { ...edit, text } }, waits ? [] : edited(inUse, { name }))
      }
      const text = typedDigits(event.text)
      const waits = text === '' || heldTo(LIMITS[edit.kind], Number(text)) !== Number(text)
      return step({ ...panel, field: { ...edit, text } }, waits ? [] : edited(inUse, { [edit.kind]: Number(text) }))
    }
    case 'step': {
      const typed = field?.kind === event.field && field.text !== '' ? heldTo(LIMITS[event.field], Number(field.text)) : inUse[event.field]
      const value = nextNumber(event.field, typed, event.by)
      const next = field !== null && field.kind === event.field ? { ...panel, field: { ...field, text: String(value) } } : panel
      const changes = edited(inUse, { [event.field]: value })
      return step(next, changes.length === 0 ? [] : [...changes, { type: 'say', text: spokenNumber(event.field, value) }])
    }
    case 'drop':
      return step(panel, moveTo(event.presetId, event.toIndex, state), 'primary')
    case 'move': {
      const from = presetsInUse(state.presets).findIndex(({ id }) => id === event.presetId)
      // Focus stays on the name, and what is typed in it waits on.
      return step(panel, moveTo(event.presetId, from + event.by, state))
    }
  }
}

/** The change that moves a preset to a place among those in use, or none if it is there already or there is no such place: the ends don't wrap around. */
function moveTo(presetId: string, toIndex: number, state: TimerState): readonly PanelCommand[] {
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
export function runPanelCommands(
  store: Pick<
    TimerStore,
    'switchPreset' | 'newPreset' | 'deletePreset' | 'editPreset' | 'movePreset' | 'dropUntouched' | 'editLength' | 'announce' | 'sayNameTaken'
  >,
  commands: readonly PanelCommand[],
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

// --- What the card and the panel show ----------------------------------------

/** The preset's name on the card, beside the tag (handoff 4.2). */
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
  const text = state.justOnce === true ? PANEL_WORDS.justOnce : (presetInUse(state.presets, state.presetId)?.name ?? '')
  const lengths = `${preset.focusMinutes} min focus, ${preset.shortBreakMinutes} min break, ${preset.longBreakMinutes} min long break`
  return { text, name: `Preset: ${text}`, description: `Preset: ${lengths} after ${preset.longBreakAfter} sessions${shortcutsOn ? ' (E)' : ''}` }
}

export interface PanelName {
  readonly id: string
  readonly name: string
  /** The one in use: a field, not a button. */
  readonly inUse: boolean
}

export interface PanelNumber {
  readonly field: PresetField
  readonly label: string
  readonly text: string
  /** "min" after it, or nothing after the sessions. */
  readonly unit: string
  readonly less: { readonly name: string; readonly atLimit: boolean }
  readonly more: { readonly name: string; readonly atLimit: boolean }
}

export interface PanelView {
  readonly names: readonly PanelName[]
  /** The name of the preset in use, as typed so far. */
  readonly nameText: string
  /** There is a plus: not at 12. */
  readonly canAdd: boolean
  /** There is a Delete: not with one left. */
  readonly canDelete: boolean
  readonly numbers: readonly PanelNumber[]
  readonly round: readonly RoundBlock[]
  /** How long a round takes, or the limits of the number you are in. */
  readonly line: SpokenLine
}

/** What the panel shows, or null while the presets can't be read: then it is one line. */
export function panelView(panel: PanelState, { state, unread }: PanelContext): PanelView | null {
  const preset = presetInUse(state.presets, state.presetId)
  if (unread || preset === undefined) {
    return null
  }
  const { field } = panel
  const inUse = presetsInUse(state.presets)
  const limits = field === null || field.kind === 'name' ? null : limitsLine(field.kind)
  return {
    names: inUse.map(({ id, name }) => ({ id, name, inUse: id === preset.id })),
    nameText: field?.kind === 'name' ? field.text : preset.name,
    canAdd: inUse.length < MAX_PRESETS,
    canDelete: inUse.length > 1,
    numbers: NUMBER_FIELDS.map((name) => {
      const { label, less, more } = NUMBER_WORDS[name]
      const { min, max } = LIMITS[name]
      return {
        field: name,
        label,
        text: field?.kind === name ? field.text : String(preset[name]),
        unit: name === 'longBreakAfter' ? '' : PANEL_WORDS.minutes,
        less: { name: less, atLimit: preset[name] <= min },
        more: { name: more, atLimit: preset[name] >= max },
      }
    }),
    round: roundBlocks(preset),
    line: limits === null ? roundLine(preset) : { text: limits, spoken: limits },
  }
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
export function menuView({ state, unread }: PanelContext): MenuView | null {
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
