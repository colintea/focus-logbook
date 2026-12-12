/**
 * Keyboard shortcuts on the Timer page (spec 6.2, D-75): Space start / pause,
 * E edit time, S stop / skip break. T (tag) arrives with the tag picker in
 * slice 9.
 *
 * A pure function from a key press, and where it happened, to the screen
 * event it means, so every rule is tested here (D-69). The Timer page listens
 * for keys while it is open, which keeps shortcuts to that page.
 */

import { timerControls } from './display.ts'
import type { ScreenEvent } from './timerScreen.ts'
import type { TimerView } from './timer.ts'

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
  if (element.isContentEditable === true || tag === 'textarea' || tag === 'select' || FIELD_ROLES.has(role)) {
    return 'field'
  }
  // A greyed-out control's press does nothing, so Space there is the shortcut instead (D-99).
  const pressable = element.ariaDisabled !== 'true'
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
  readonly view: Pick<TimerView, 'mode' | 'status'>
}

export interface ShortcutResult {
  /** What the key means, or null to ignore it. */
  readonly event: ScreenEvent | null
  /**
   * Stop the browser's own handling of the key: Space scrolling the page, or
   * the E just pressed being typed into the edit field it opens.
   */
  readonly preventDefault: boolean
}

const IGNORED: ShortcutResult = Object.freeze({ event: null, preventDefault: false })

/**
 * What a key press does on the Timer page (D-75). Ignored while typing in a
 * field, with Ctrl, Cmd or Alt held (browser shortcuts keep working), on key
 * auto-repeat, while the edit popover or the preset editor is open (D-78,
 * D-99: S on their buttons does nothing), and while the discard prompt is
 * open, where Esc means Keep going. A key that does nothing in the current
 * state is ignored.
 *
 * Space on a focused button is left to the browser, which presses that
 * button: Space never acts twice. Space on a greyed-out control (aria-disabled)
 * is the shortcut instead, and the browser's own press is prevented, so it
 * starts or pauses exactly once (D-99). Anywhere else Space never scrolls the
 * page, even when it is ignored.
 */
export function shortcutFor(press: KeyPress, context: ShortcutContext): ShortcutResult {
  const isSpace = press.key === ' '
  if (context.target === 'field' || press.ctrlKey || press.metaKey || press.altKey) {
    return IGNORED
  }
  if (isSpace && context.target === 'space_control') {
    return IGNORED
  }
  const ignored: ShortcutResult = isSpace ? { event: null, preventDefault: true } : IGNORED
  if (context.editOpen || context.presetEditorOpen) {
    return ignored
  }
  if (context.promptOpen) {
    return press.key === 'Escape' ? { event: { type: 'keep_going' }, preventDefault: true } : ignored
  }
  if (press.repeat) {
    return ignored
  }
  const { primary, secondary } = timerControls(context.view)
  let event: ScreenEvent | null = null
  if (isSpace) {
    event = { type: 'act', action: primary.action }
  } else if (press.key.toLowerCase() === 'e' && context.view.status === 'idle') {
    event = { type: 'open_edit' }
  } else if (press.key.toLowerCase() === 's' && secondary.enabled) {
    event = { type: 'act', action: secondary.action }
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
 * review): the ones built so far, so T joins in slice 9. The list is the same
 * in every timer state, as in the mockup: E stays listed while a timer runs,
 * though it does nothing then. Only S's label follows the mode: Stop during
 * focus, Skip break during a break.
 */
export function shortcutHints(view: Pick<TimerView, 'mode'>): readonly ShortcutHint[] {
  return [
    { key: 'Space', label: 'Start / pause' },
    { key: 'E', label: 'Edit time' },
    { key: 'S', label: view.mode === 'focus' ? 'Stop' : 'Skip break' },
  ]
}
