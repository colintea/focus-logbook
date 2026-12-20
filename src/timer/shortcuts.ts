/**
 * Keyboard shortcuts on the Timer page (spec 6.2, D-75): Space start / pause,
 * E edit time, S stop / skip break, T tag (D-101). The Keyboard shortcuts
 * setting turns them off (D-76, D-115).
 *
 * A pure function from a key press, and where it happened, to the screen
 * event it means, so every rule is tested here (D-69). The Timer page listens
 * for keys while it is open, which keeps shortcuts to that page.
 */

import { timerControls } from './display.ts'
import { TAG_PICKER_WORDS } from './tagPicker.ts'
import type { ScreenEvent } from './timerScreen.ts'
import type { TimerView } from './timer.ts'

/** What a shortcut does: a timer screen event, or T opening the tag picker (D-101). */
export type ShortcutEvent = ScreenEvent | { readonly type: 'open_tag_picker' }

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
  /** "true" on a control that is greyed out but stays focusable, such as a chip while a run is under way (D-90). */
  readonly ariaDisabled?: string | null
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
  // A greyed-out control's press does nothing, so Space there is the shortcut instead (D-99).
  const pressable = element.ariaDisabled !== 'true'
  if (tag === 'select') {
    // A select takes Space and the arrow keys to open and change; greyed out (the pop-out's preset
    // switcher while presets can't change), it never opens or changes, so Space starts or pauses (D-121).
    return pressable ? 'field' : 'other'
  }
  if (element.isContentEditable === true || tag === 'textarea' || FIELD_ROLES.has(role)) {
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
  /** The time edit popover is open (D-78). Its own keys (Enter, Esc, Tab) are handled by the popover. */
  readonly editOpen: boolean
  /** The discard prompt is open (D-74). */
  readonly promptOpen: boolean
  /** The preset editor, or its delete confirmation, is open (D-99). Its own keys (Enter, Esc, Tab) are handled by the editor. */
  readonly presetEditorOpen: boolean
  /** The tag picker is open (D-101). Its own keys (Up, Down, Enter, Esc, Tab) are handled by the picker. */
  readonly tagPickerOpen: boolean
  /**
   * The Keyboard shortcuts setting (D-76, D-115). Off, Space, E, S and T do
   * nothing, Space on a greyed-out control included, and none of them is
   * kept from the browser: keys that act on the focused control work as
   * usual. Esc in the discard prompt still keeps going: it is the prompt's
   * own key, not a character shortcut (D-74).
   */
  readonly shortcutsOn: boolean
  readonly view: Pick<TimerView, 'mode' | 'status'>
}

export interface ShortcutResult {
  /** What the key means, or null to ignore it. */
  readonly event: ShortcutEvent | null
  /**
   * Stop the browser's own handling of the key: Space scrolling the page, or
   * the E or T just pressed being typed into the field it opens.
   */
  readonly preventDefault: boolean
}

const IGNORED: ShortcutResult = Object.freeze({ event: null, preventDefault: false })

/**
 * What a key press does on the Timer page (D-75). Ignored while typing in a
 * field, with Ctrl, Cmd or Alt held (browser shortcuts keep working), on key
 * auto-repeat, while the edit popover, the preset editor or the tag picker is
 * open (D-78, D-99, D-101: S on their buttons does nothing), and while the
 * discard prompt is open, where Esc means Keep going. A key that does nothing
 * in the current state is ignored: T during a break, say (D-101).
 *
 * Space on a focused button is left to the browser, which presses that
 * button: Space never acts twice. Space on a greyed-out control (aria-disabled)
 * is the shortcut instead, and the browser's own press is prevented, so it
 * starts or pauses exactly once (D-99). Anywhere else Space never scrolls the
 * page, even when it is ignored.
 *
 * With the Keyboard shortcuts setting off (D-115), no key is a shortcut, and
 * nothing is prevented: Space on a focused button presses it, Space on a
 * greyed-out control presses it too (which does nothing, like a click), and
 * Space elsewhere does what the browser does. Only Esc in the discard prompt
 * still keeps going.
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
  if (context.editOpen || context.presetEditorOpen || context.tagPickerOpen) {
    return ignored
  }
  if (context.promptOpen) {
    return press.key === 'Escape' ? { event: { type: 'keep_going' }, preventDefault: true } : ignored
  }
  if (!context.shortcutsOn || press.repeat) {
    return ignored
  }
  const { primary, secondary } = timerControls(context.view)
  const letter = press.key.toLowerCase()
  let event: ShortcutEvent | null = null
  if (isSpace) {
    event = { type: 'act', action: primary.action }
  } else if (letter === 'e' && context.view.status === 'idle') {
    event = { type: 'open_edit' }
  } else if (letter === 's' && secondary.enabled) {
    event = { type: 'act', action: secondary.action }
  } else if (letter === 't' && context.view.mode === 'focus') {
    // During focus, ready, running or paused; breaks have no tag (D-101).
    event = { type: 'open_tag_picker' }
  }
  return event === null ? ignored : { event, preventDefault: true }
}

/** One shortcut in the footer: the key and what it does. */
export interface ShortcutHint {
  readonly key: string
  readonly label: string
}

/**
 * The shortcuts listed in the footer (D-75, as clarified in the slice 6
 * review): the ones built so far. The list is the same in every timer state:
 * E stays listed while a timer runs, as in the mockup, and T during a break
 * (D-101), though they do nothing then. Only S's label follows the mode:
 * Stop during focus, Skip break during a break.
 */
export function shortcutHints(view: Pick<TimerView, 'mode'>): readonly ShortcutHint[] {
  return [
    { key: 'Space', label: 'Start / pause' },
    { key: 'E', label: 'Edit time' },
    { key: 'S', label: view.mode === 'focus' ? 'Stop' : 'Skip break' },
    { key: 'T', label: TAG_PICKER_WORDS.shortcut },
  ]
}
