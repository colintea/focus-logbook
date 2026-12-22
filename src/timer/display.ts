/**
 * What the timer screen shows, as text and simple values (spec 6.2, 6.3;
 * D-33, D-67, D-68). Pure functions over the logic's TimerView and
 * TimerState, so every display rule is tested here and the screen only renders
 * the results (D-69).
 */

import { pageTitle } from '../appName.ts'
import type { FocusOutcome } from './session.ts'
import type { BreakOutcome, Step, TimerState, TimerView } from './timer.ts'
import type { PresetLengths, TimerMode } from './validation.ts'

const MODE_NAMES: { readonly [M in TimerMode]: string } = {
  focus: 'Focus',
  short_break: 'Short break',
  long_break: 'Long break',
}

/** The mode in words, so color is never the only signal (D-33): "Focus", "Short break", "Long break". */
export function modeName(mode: TimerMode): string {
  return MODE_NAMES[mode]
}

/**
 * A time as minutes:seconds. Rounded up to the whole second, so a 25-minute
 * timer shows 25:00 at the start and 00:00 only at the end. Minutes go past
 * 59 (a 120-minute session shows 120:00).
 *
 * On the timer the minutes have at least two digits (05:00), so the digits
 * keep their width as the time runs down; the tab title uses as few as
 * needed (5:00). Throws a RangeError for a time that isn't a finite number.
 */
export function formatClock(seconds: number, { padMinutes = true }: { padMinutes?: boolean } = {}): string {
  if (!Number.isFinite(seconds)) {
    throw new RangeError('The time must be a finite number of seconds.')
  }
  const whole = Math.max(0, Math.ceil(seconds))
  const minutes = String(Math.floor(whole / 60))
  const rest = String(whole % 60).padStart(2, '0')
  return `${padMinutes ? minutes.padStart(2, '0') : minutes}:${rest}`
}

/**
 * The label beside the dots, above the time. It names the mode (D-33) and
 * where the long-break cycle stands, in words as well as dots: during focus,
 * the session at hand ("Focus · Session 2 of 4"); during a break, the sessions
 * done ("Short break · 2 of 4 sessions done"), as the focus session left them
 * (D-67). The same while paused, so the label and dots stay put.
 */
export function modeLabel(view: Pick<TimerView, 'mode' | 'dots' | 'longBreakAfter' | 'focusSession'>): string {
  return view.mode === 'focus'
    ? `Focus · Session ${view.focusSession} of ${view.longBreakAfter}`
    : `${modeName(view.mode)} · ${dotsLabel(view)}`
}

/** "Paused" while the timer is paused, shown above the mode label and dots; null otherwise. */
export function pausedLabel(view: Pick<TimerView, 'status'>): string | null {
  return view.status === 'paused' ? 'Paused' : null
}

/** The tab title on the Today page when no timer has started (D-68). Every other page has its own name then (src/shell/pages.ts). */
export const IDLE_TITLE = pageTitle('Today')

/**
 * The browser tab title (D-68): "24:13 · Focus" while running,
 * "Paused · 24:13 · Focus" while paused, "Today · Wellspent" before a focus
 * session or break starts.
 */
export function tabTitle(view: Pick<TimerView, 'mode' | 'status' | 'remainingSeconds'>): string {
  if (view.status === 'idle') {
    return IDLE_TITLE
  }
  const time = `${formatClock(view.remainingSeconds, { padMinutes: false })} · ${modeName(view.mode)}`
  return view.status === 'paused' ? `Paused · ${time}` : time
}

/**
 * During a break, the line where the tag pill sits during focus: what comes
 * next, as in the mockup ("Up next: Focus · Session 3 · 25:00"). A break is
 * always followed by a fresh focus timer of the preset's length (spec 3.2,
 * 6.2); its session number is the one its label will show, so session 1 after
 * a long break or on a new day. It ends with the tag the next session will
 * get, which carries over (D-100): "… · 25:00 · AZ-104 study", or "· Tag" for
 * a tag whose name was never read (tagPicker.ts's chosenTagName, D-106); with
 * no tag (null) it ends at the length. Null during focus.
 */
export function nextLine(
  view: Pick<TimerView, 'mode' | 'focusSession'>,
  preset: Pick<PresetLengths, 'focusMinutes'>,
  tagName: string | null,
): string | null {
  return nextLineRuns(view, preset, tagName)?.join(' ') ?? null
}

/**
 * The Up next line (nextLine) in the runs the screen keeps whole (D-108):
 * each part with the "·" that follows it, so in a narrow window the line
 * breaks only after a "·", never inside the tag name or the time:
 * "Up next: Focus ·", "Session 3 ·", "25:00 ·", "AZ-104 study". Joined with
 * spaces they are nextLine. Null during focus.
 */
export function nextLineRuns(
  view: Pick<TimerView, 'mode' | 'focusSession'>,
  preset: Pick<PresetLengths, 'focusMinutes'>,
  tagName: string | null,
): readonly string[] | null {
  if (view.mode === 'focus') {
    return null
  }
  const parts = ['Up next: Focus', `Session ${view.focusSession}`, formatClock(preset.focusMinutes * 60)]
  if (tagName !== null) {
    parts.push(tagName)
  }
  return parts.map((part, index) => (index < parts.length - 1 ? `${part} ·` : part))
}

export type DotState = 'done' | 'current' | 'todo'

/**
 * One dot per session before the long break (spec 3.4): done for each counted
 * session; during focus, the next dot marks the session at hand. The count
 * comes from the view, so it is frozen during a break (D-67).
 */
export function dotStates(view: Pick<TimerView, 'mode' | 'dots' | 'longBreakAfter'>): readonly DotState[] {
  return Array.from({ length: view.longBreakAfter }, (_, index): DotState => {
    if (index < view.dots) {
      return 'done'
    }
    return index === view.dots && view.mode === 'focus' ? 'current' : 'todo'
  })
}

/** The dots in words: "2 of 4 sessions done". Part of the label during a break. */
export function dotsLabel(view: Pick<TimerView, 'dots' | 'longBreakAfter'>): string {
  return `${view.dots} of ${view.longBreakAfter} sessions done`
}

/** The progress bar's accessible name: "Focus progress", "Short break progress". */
export function progressLabel(mode: TimerMode): string {
  return `${modeName(mode)} progress`
}

/** What a timer button does. */
export type TimerAction = 'start' | 'pause' | 'resume' | 'stop' | 'skip'

/** What a button shows: its action and label. */
export interface TimerButtonFace {
  readonly action: TimerAction
  readonly label: string
}

export interface TimerControl extends TimerButtonFace {
  readonly enabled: boolean
}

const START_FOCUS: TimerButtonFace = { action: 'start', label: 'Start focus' }
const START_BREAK: TimerButtonFace = { action: 'start', label: 'Start break' }
const PAUSE: TimerButtonFace = { action: 'pause', label: 'Pause' }
const RESUME: TimerButtonFace = { action: 'resume', label: 'Resume' }
const STOP: TimerButtonFace = { action: 'stop', label: 'Stop' }
const SKIP_BREAK: TimerButtonFace = { action: 'skip', label: 'Skip break' }

/**
 * Every face each button can show, in any mode. The screen sizes each button
 * to fit its longest face, so a button never changes width when its label
 * changes (Start focus → Pause → Resume) or when the mode changes.
 */
export const BUTTON_FACES: {
  readonly primary: readonly TimerButtonFace[]
  readonly secondary: readonly TimerButtonFace[]
} = {
  primary: [START_FOCUS, START_BREAK, PAUSE, RESUME],
  secondary: [STOP, SKIP_BREAK],
}

/**
 * The two buttons (spec 6.2). The main one starts, pauses or resumes. The
 * other is Stop during focus, usable once the session has started, or Skip
 * break during a break, usable before or after the break starts.
 */
export function timerControls(view: Pick<TimerView, 'mode' | 'status'>): {
  readonly primary: TimerControl
  readonly secondary: TimerControl
} {
  const isFocus = view.mode === 'focus'
  let primary: TimerButtonFace
  if (view.status === 'running') {
    primary = PAUSE
  } else if (view.status === 'paused') {
    primary = RESUME
  } else {
    primary = isFocus ? START_FOCUS : START_BREAK
  }
  const secondary: TimerControl = isFocus
    ? { ...STOP, enabled: view.status !== 'idle' }
    : { ...SKIP_BREAK, enabled: true }
  return { primary: { ...primary, enabled: true }, secondary }
}

const FOCUS_ENDED: { readonly [O in FocusOutcome]: string } = {
  completed: 'Focus session complete.',
  stopped_early: 'Focus session stopped.',
  auto_ended: 'Focus session ended after 60 minutes paused.',
}

const BREAK_ENDED: { readonly [O in BreakOutcome]: string } = {
  completed: 'complete.',
  skipped: 'skipped.',
  auto_ended: 'ended after 60 minutes paused.',
}

/** The status changes worth announcing, keyed "before>after". */
const STATUS_CHANGED: { readonly [change: string]: string | undefined } = {
  'idle>running': 'started.',
  'running>paused': 'paused.',
  'paused>running': 'resumed.',
}

/**
 * What screen readers hear after an action or a tick: changes of state only,
 * never the time ticking down (spec 6.3). A run that ended is announced with
 * what comes next; a refused action with the reason. Null when nothing
 * changed, so the last announcement stays.
 */
export function announcement(before: TimerState, step: Step): string | null {
  const after = step.state.timer
  const { ended } = step
  if (ended !== null) {
    let endText: string
    if (ended.type === 'break_ended') {
      endText = `${modeName(ended.mode)} ${BREAK_ENDED[ended.outcome]}`
    } else {
      endText = FOCUS_ENDED[ended.type === 'focus_saved' ? ended.record.outcome : ended.outcome]
    }
    const nextText = after.mode === 'focus' ? 'Ready to focus.' : `${modeName(after.mode)} ready to start.`
    return `${endText} ${nextText}`
  }
  if (step.error !== null) {
    return step.error
  }
  const change = STATUS_CHANGED[`${before.timer.countdown.status}>${after.countdown.status}`]
  return change === undefined ? null : `${modeName(after.mode)} ${change}`
}
