/**
 * Keyboard shortcuts (spec 6.8, D-75): Space start / pause, E presets, S stop /
 * skip break, T tag (D-101), N notes (D-178), D distraction-free (D-188). The
 * Keyboard shortcuts setting turns them off (D-76, D-115). Undo, Ctrl+Z or
 * Cmd+Z, is at the end (isUndoKey): it works on every page, and with the
 * setting off (D-152). So is what keeps the browser's own undo in its field
 * (isUndoElsewhere, D-178).
 *
 * A pure function from a key press, and where it happened, to the screen
 * event it means, so every rule is tested here (D-69). The timer listens for
 * keys while it is on the screen: on Today, and in distraction-free, whichever
 * page is behind it. On every other page the shell does, by the same rules
 * (keyElsewhere, D-158, D-190).
 */

import { timerControls } from './display.ts'
import type { ScreenEvent } from './timerScreen.ts'
import type { TimerView } from './timer.ts'

/**
 * What a shortcut does: a timer screen event, T opening the tag picker
 * (D-101), or closing it while it is only one line (D-176), E opening or
 * closing the presets, N opening or closing the notes (D-178), or Esc closing
 * the open row in a list of sessions (D-179) or one of the two (D-150). In
 * distraction-free (D-188) E opens and closes the menu, and Esc closes that,
 * and then goes back. D goes in and out.
 */
export type ShortcutEvent =
  | ScreenEvent
  | { readonly type: 'open_tag_picker' }
  | { readonly type: 'close_tag_picker' }
  | { readonly type: 'toggle_presets' }
  | { readonly type: 'close_presets' }
  | { readonly type: 'toggle_notes' }
  | { readonly type: 'close_notes' }
  | { readonly type: 'close_row' }
  | { readonly type: 'toggle_menu' }
  | { readonly type: 'close_menu' }
  | { readonly type: 'toggle_distraction_free' }
  | { readonly type: 'leave_distraction_free' }

/**
 * What has keyboard focus, as far as shortcuts care: a field that takes
 * typing, a control that Space presses by itself (a button, checkbox or radio
 * button), or anything else (the page, a link, or a greyed-out control, whose
 * press would do nothing; D-99).
 */
export type KeyTarget = 'field' | 'space_control' | 'other'

/** The parts of the focused element that tell what it is. An HTMLElement fits. */
export interface FocusedElement {
  readonly tagName: string
  /** An input's or button's type. */
  readonly type?: string
  readonly isContentEditable?: boolean
  readonly role?: string | null
  /** "true" on a control that is greyed out but stays focusable, such as a preset's minus at its limit. */
  readonly ariaDisabled?: string | null
  /** data-keeps-space, on a control that keeps Space while it is greyed out too: a preset's minus and plus at their limit (D-177), a switch, History's arrows (D-190). */
  readonly dataset?: { readonly keepsSpace?: string }
}

/** Inputs that Space presses or toggles. Every other input takes typing. */
const SPACE_INPUT_TYPES = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'reset', 'submit'])
const SPACE_ROLES = new Set(['button', 'checkbox', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'radio', 'switch', 'tab'])
const FIELD_ROLES = new Set(['combobox', 'searchbox', 'slider', 'spinbutton', 'textbox'])

export function keyTargetOf(element: FocusedElement | null): KeyTarget {
  if (element === null) {
    return 'other'
  }
  const tag = element.tagName.toLowerCase()
  const role = element.role ?? ''
  // A greyed-out control's press does nothing, so Space there is the shortcut instead (D-99). Not on a minus or plus
  // at its limit, where one press too many would start the session (D-177).
  const pressable = element.ariaDisabled !== 'true' || element.dataset?.keepsSpace !== undefined
  if (element.isContentEditable === true || tag === 'textarea' || tag === 'select' || FIELD_ROLES.has(role)) {
    return 'field'
  }
  if (tag === 'input') {
    return SPACE_INPUT_TYPES.has((element.type ?? 'text').toLowerCase()) ? (pressable ? 'space_control' : 'other') : 'field'
  }
  if (tag === 'button' || tag === 'summary' || SPACE_ROLES.has(role)) {
    return pressable ? 'space_control' : 'other'
  }
  return 'other'
}

/** The parts of a keydown event that shortcuts read. A KeyboardEvent fits. */
export interface KeyPress {
  /** KeyboardEvent.key: " " for Space, "e" or "E", "Escape". */
  readonly key: string
  readonly ctrlKey: boolean
  /** Cmd on a Mac, the Windows key elsewhere. */
  readonly metaKey: boolean
  readonly altKey: boolean
  /** True for the presses a held key repeats. */
  readonly repeat: boolean
}

export interface ShortcutContext {
  readonly target: KeyTarget
  /** The list of presets is open, or one of them in its place (D-150, D-195). The keys in their fields are handled by the fields. */
  readonly presetsOpen: boolean
  /**
   * The notes are open under the card (D-178). Esc in the note itself is
   * handled by the note.
   */
  readonly notesOpen: boolean
  /** A finished session's row is open (D-179). Esc in its fields is handled by the fields. */
  readonly rowOpen?: boolean
  /**
   * Only the timer shows (D-188). Left out where there is no distraction-free,
   * as in the pop-out: D does nothing there, and is left to the browser.
   */
  readonly distractionFree?: boolean
  /** Its menu is open, or "Just this once" on a break. Esc in the number is handled by the field. */
  readonly menuOpen?: boolean
  /**
   * The tag picker is open (D-101). Its own keys (Up, Down, Enter, Esc, Tab)
   * are handled by the picker. 'one_line' while the tags can't be read: with
   * no field to type in, T closes it again (D-176). Left out in the pop-out,
   * which has none: T does nothing there, and is left to the browser (D-157).
   */
  readonly tagPickerOpen?: boolean | 'one_line'
  /**
   * The Keyboard shortcuts setting (D-76, D-115). Off, Space, E, S, T, N and D do
   * nothing, Space on a greyed-out control included, and none of them is
   * kept from the browser: keys that act on the focused control work as
   * usual. Esc still closes the presets or the notes, and leaves
   * distraction-free: it isn't a character shortcut (D-150).
   */
  readonly shortcutsOn: boolean
  readonly view: Pick<TimerView, 'mode' | 'status'>
}

export interface ShortcutResult {
  /** What the key means, or null to ignore it. */
  readonly event: ShortcutEvent | null
  /**
   * Stop the browser's own handling of the key: Space scrolling the page, or
   * the T or N just pressed being typed into the field it opens.
   */
  readonly preventDefault: boolean
}

const IGNORED: ShortcutResult = Object.freeze({ event: null, preventDefault: false })

/**
 * Esc that closes the open row (D-179): not in a field, which it leaves first.
 * In a tab without the timer this is the only key there is, so the page asks
 * for it alone.
 */
export function closesRow(press: KeyPress, { target, rowOpen = false }: Pick<ShortcutContext, 'target' | 'rowOpen'>): boolean {
  return press.key === 'Escape' && rowOpen && target !== 'field' && !press.repeat && !press.ctrlKey && !press.metaKey && !press.altKey
}

/**
 * D, which goes into distraction-free and out of it (D-188), with the guards of
 * every key: not in a field, with Ctrl, Cmd or Alt held, on a repeat, or with
 * the shortcuts off.
 */
export function isDistractionFreeKey(press: KeyPress, { target, shortcutsOn }: Pick<ShortcutContext, 'target' | 'shortcutsOn'>): boolean {
  return press.key.toLowerCase() === 'd' && shortcutsOn && target !== 'field' && !press.repeat && !press.ctrlKey && !press.metaKey && !press.altKey
}

/**
 * What a key press does where the timer is on the screen (D-75). Ignored while
 * typing in a field, with Ctrl, Cmd or Alt held (browser shortcuts keep
 * working), on key auto-repeat, and while the tag picker is open (D-101), all
 * but T while it is only one line (D-176). A key that does nothing in the
 * current state is ignored: T during a break, say (D-101), or E once a session
 * runs, and while a break is on offer (D-150).
 *
 * Esc closes one thing at a time (handoff 4.10): the field you are in and an
 * open list or box have their own. After those it closes the presets, whose
 * list lies over the page (D-195), then the open row, and then the notes. In
 * distraction-free (D-188) it
 * closes the menu, the notes, and then goes back; what is behind it isn't
 * asked about. T does nothing there.
 *
 * Space on a focused button is left to the browser, which presses that
 * button: Space never acts twice. Space on a greyed-out control (aria-disabled)
 * is the shortcut instead, and the browser's own press is prevented, so it
 * starts or pauses exactly once (D-99), all but on a preset's minus or plus at
 * its limit, where it does nothing (D-177). Anywhere else Space never scrolls the
 * page, even when it is ignored.
 *
 * With the Keyboard shortcuts setting off (D-115), no key is a shortcut, and
 * nothing is prevented: Space on a focused button presses it, Space on a
 * greyed-out control presses it too (which does nothing, like a click), and
 * Space elsewhere does what the browser does. Only Esc still closes the
 * presets or the notes, and leaves distraction-free.
 */
export function shortcutFor(press: KeyPress, context: ShortcutContext): ShortcutResult {
  const isSpace = press.key === ' '
  if (context.target === 'field' || press.ctrlKey || press.metaKey || press.altKey) {
    return IGNORED
  }
  if (isSpace && context.target === 'space_control') {
    return IGNORED
  }
  // Off, a key that isn't handled is left to the browser (D-115).
  const ignored: ShortcutResult = isSpace && context.shortcutsOn ? { event: null, preventDefault: true } : IGNORED
  const letter = press.key.toLowerCase()
  if (context.tagPickerOpen === 'one_line' && letter === 't' && context.shortcutsOn && !press.repeat) {
    return { event: { type: 'close_tag_picker' }, preventDefault: true }
  }
  if (context.tagPickerOpen === true || context.tagPickerOpen === 'one_line') {
    return ignored
  }
  if (press.key === 'Escape' && context.menuOpen === true && !press.repeat) {
    return { event: { type: 'close_menu' }, preventDefault: true }
  }
  if (press.key === 'Escape' && context.presetsOpen && !press.repeat) {
    return { event: { type: 'close_presets' }, preventDefault: true }
  }
  if (closesRow(press, context)) {
    return { event: { type: 'close_row' }, preventDefault: true }
  }
  if (press.key === 'Escape' && context.notesOpen && !press.repeat) {
    return { event: { type: 'close_notes' }, preventDefault: true }
  }
  if (press.key === 'Escape' && context.distractionFree === true && !press.repeat) {
    return { event: { type: 'leave_distraction_free' }, preventDefault: true }
  }
  if (!context.shortcutsOn || press.repeat) {
    return ignored
  }
  const { primary, secondary } = timerControls(context.view)
  let event: ShortcutEvent | null = null
  if (isSpace) {
    event = { type: 'act', action: primary.action }
  } else if (letter === 'e' && context.view.mode === 'focus' && context.view.status === 'idle') {
    // Only before a focus session, as presets themselves (D-150).
    event = { type: context.distractionFree === true ? 'toggle_menu' : 'toggle_presets' }
  } else if (letter === 's' && secondary.enabled) {
    event = { type: 'act', action: secondary.action }
  } else if (letter === 't' && context.tagPickerOpen !== undefined && context.view.mode === 'focus' && context.distractionFree !== true) {
    // During focus, ready, running or paused; breaks have no tag (D-101). Nor does distraction-free show one (D-188).
    event = { type: 'open_tag_picker' }
  } else if (letter === 'n') {
    // Whenever the card has a timer, on a break too (D-178).
    event = { type: 'toggle_notes' }
  } else if (context.distractionFree !== undefined && isDistractionFreeKey(press, context)) {
    event = { type: 'toggle_distraction_free' }
  }
  return event === null ? ignored : { event, preventDefault: true }
}

// --- On a page other than Today (D-158, D-190) -------------------------------

/** What E, T and N open on Today, which comes first: the presets, the tag list or the notes. */
export type OpensOnToday = 'presets' | 'tag_list' | 'notes'

/** What a key does on another page: Space, S and D work there, and E, T and N lead to Today. */
export type KeyElsewhereEvent = ScreenEvent | { readonly type: 'toggle_distraction_free' } | { readonly type: 'open_today'; readonly opens: OpensOnToday }

export interface KeyElsewhereContext extends Pick<ShortcutContext, 'target' | 'shortcutsOn' | 'view'> {
  /** This tab has the timer. Any other hears no key: Space scrolls there, as anywhere on the web. */
  readonly hasTimer: boolean
}

export interface KeyElsewhereResult {
  readonly event: KeyElsewhereEvent | null
  /** Stop the browser's own handling of the key: Space scrolling the page, or the T or N being typed into the field it leads to. */
  readonly preventDefault: boolean
}

/** What a shortcut on Today is on another page: the same, or what Today opens with. Only what can happen with nothing open is in it. */
function elsewhere(event: ShortcutEvent | null): KeyElsewhereEvent | null {
  switch (event?.type) {
    case 'act':
    case 'toggle_distraction_free':
      return event
    case 'toggle_presets':
      return { type: 'open_today', opens: 'presets' }
    case 'open_tag_picker':
      return { type: 'open_today', opens: 'tag_list' }
    case 'toggle_notes':
      return { type: 'open_today', opens: 'notes' }
    default:
      return null
  }
}

/**
 * What a key press does on History, a tag's page, Settings and "Nothing here"
 * (D-158, D-190): what it does on Today with nothing open (shortcutFor), with
 * the same guards. So E, T and N lead to Today only when they would do
 * something there: E before a session, T not on a break. What is open under
 * Today's card isn't asked about: N always opens the notes.
 */
export function keyElsewhere(press: KeyPress, { hasTimer, ...context }: KeyElsewhereContext): KeyElsewhereResult {
  if (!hasTimer) {
    return { event: null, preventDefault: false }
  }
  const { event, preventDefault } = shortcutFor(press, { ...context, presetsOpen: false, notesOpen: false, tagPickerOpen: false, distractionFree: false })
  return { event: elsewhere(event), preventDefault }
}

// --- The menu on a tag's page (D-190) ----------------------------------------

/**
 * Does a key in the open menu of a tag's page stay there? Every key does, so
 * none reaches the timer, as in a row's tag list. With Ctrl, Cmd or Alt it
 * means what it means anywhere: Undo, say. What the key does in the menu
 * itself, Space on an item too, is the browser's and the menu's own.
 */
export function staysInMenu(press: Pick<KeyPress, 'ctrlKey' | 'metaKey' | 'altKey'>): boolean {
  return !press.ctrlKey && !press.metaKey && !press.altKey
}

// --- The tag list in a finished session's row (D-186) ------------------------

export interface RowListKey {
  /** It closes the list. */
  readonly closes: boolean
  /** The page doesn't hear of it. */
  readonly stays: boolean
  /** Stop the browser's own handling of the key: Space scrolling the page. */
  readonly preventDefault: boolean
}

/**
 * What a key does in the tag list of a finished session's row, when it isn't
 * one of the list's own (tagPickerKey). It never reaches the timer: while the
 * tags can't be read the list is one line, with no field to type in, and
 * Space would start a session there and T open the card's list over it. T
 * closes it, as on the card (D-176), unless the shortcuts are off. With Ctrl,
 * Cmd or Alt a key means what it means anywhere: Undo, say.
 */
export function rowListKey(press: KeyPress, { oneLine, shortcutsOn }: { readonly oneLine: boolean; readonly shortcutsOn: boolean }): RowListKey {
  if (press.ctrlKey || press.metaKey || press.altKey) {
    return { closes: false, stays: false, preventDefault: false }
  }
  const isShortcut = oneLine && shortcutsOn
  return { closes: isShortcut && press.key.toLowerCase() === 't' && !press.repeat, stays: true, preventDefault: isShortcut && press.key === ' ' }
}

// --- Undo (D-152) ------------------------------------------------------------

/** Inputs that take no typing: the ones Space presses, and a slider. */
const TEXTLESS_INPUT_TYPES = new Set([...SPACE_INPUT_TYPES, 'range'])

/** Is this a field that keeps its own undo of what you typed in it? */
function takesText(element: FocusedElement | null): boolean {
  if (element === null) {
    return false
  }
  const tag = element.tagName.toLowerCase()
  return element.isContentEditable === true || tag === 'textarea' || (tag === 'input' && !TEXTLESS_INPUT_TYPES.has((element.type ?? 'text').toLowerCase()))
}

/** The parts of a keydown event that Undo reads. */
export interface UndoKeyPress extends KeyPress {
  readonly shiftKey: boolean
}

/**
 * Is this Ctrl+Z, or Cmd+Z on a Mac, meant for the last message's Undo
 * (D-152, spec 6.8)? On every page, with the Keyboard shortcuts setting off
 * too. Not in a text field, where it undoes your typing, and not with Shift,
 * which redoes. A key that is held down is still meant for it, so its repeats
 * never reach the browser's own undo; the shell runs only the first.
 */
export function isUndoKey(press: UndoKeyPress, focused: FocusedElement | null): boolean {
  return press.key.toLowerCase() === 'z' && (press.ctrlKey || press.metaKey) && !press.altKey && !press.shiftKey && !takesText(focused)
}

/** The parts of a beforeinput event that say what an undo is about to change. An InputEvent fits. */
export interface BrowserUndo {
  readonly inputType: string
  /** The field it is about to change. */
  readonly target: unknown
}

/**
 * Is the browser about to undo or redo something in another field than the
 * one you are in (D-178)? Chrome keeps one history for the whole page, so one
 * press too many would change that field and move the cursor there. It asks
 * first, while the cursor is still where you left it.
 */
export function isUndoElsewhere({ inputType, target }: BrowserUndo, focused: unknown): boolean {
  return (inputType === 'historyUndo' || inputType === 'historyRedo') && target !== focused
}
