/**
 * The pop-out mini timer (spec 6.5; D-117 to D-121): what its bar shows,
 * when the button that opens it shows, what a key press in it does, where
 * keyboard focus goes in it after each step, and its expanded section (Show
 * more): the preset switcher, the Chime toggle, the numbers, and how much
 * the window grows and shrinks.
 *
 * Pure functions over the timer's view and the pop-out's own screen state, so
 * these rules are tested here and the pop-out stays thin (D-69), like the
 * Timer page and timerScreen.ts. The pop-out is drawn by the main tab's page
 * into the Picture-in-Picture window, from the same timer store: it is only
 * another view of the one timer (D-120). Stop under 15 minutes still asks
 * "Discard this session?" here, with timerScreen.ts's screen state, though
 * the Today page doesn't any more (D-149); slice R11 changes it. Pausing or
 * resuming from the main window leaves the question open; a step that ends
 * or discards the session, or focused time reaching 15:00, closes it
 * (currentScreen; D-120, refined in the PR #17 review).
 */

import { APP_NAME } from '../appName.ts'
import { STATS_WORDS } from '../stats/statsPage.ts'
import type { CurrentStreak } from '../stats/streaks.ts'
import { timerStreakView } from '../stats/timerNumbers.ts'
import { formatTotal, spokenTotal } from '../stats/today.ts'
import { dotStates, formatClock, modeName, type TimerAction, timerControls } from './display.ts'
import { type PresetEditor, presetRow, presetStep } from './presetScreen.ts'
import { SETTINGS_WORDS } from './settings.ts'
import {
  type SettingChangeOutcome,
  SETTING_ROWS,
  type SettingsLog,
  type SettingsPage,
  settingsPageContext,
  type SettingsPageStep,
  settingsPageStep,
  settingsPageView,
  type Spoken,
} from './settingsPage.ts'
import { type KeyPress, type KeyTarget, shortcutFor, type ShortcutResult } from './shortcuts.ts'
import type { TimerState, TimerView } from './timer.ts'
import type { TimerStore } from './timerStore.ts'
import { currentScreen, type FocusTarget, focusOnTimerChange, type ScreenEvent, type ScreenState, type ScreenStep, screenStep, type ScreenTimer } from './timerScreen.ts'

/** The pop-out's words (D-117, D-119). */
export const POP_OUT_WORDS = {
  /** The button at the top right of every page while the pop-out is closed: its name and tooltip. */
  open: 'Pop out',
  /** The same button while the pop-out is open. */
  close: 'Close the pop-out',
  /** The pop-out window's title, which the browser may show in its frame. */
  windowTitle: APP_NAME,
  /** The bar's accessible name. */
  barLabel: 'Timer',
} as const

/**
 * The size asked for when the pop-out opens (D-117): one line, about 320 px
 * wide, as tall as the bar (a 44 px ring with 8 px above and below). The
 * browser may give a bigger window; the bar stays at the top.
 */
export const POP_OUT_SIZE = { width: 320, height: 60 } as const

/**
 * What the pop-out asks for when it opens (D-117, D-118): POP_OUT_SIZE, and
 * that size every time. Chrome and Edge otherwise reopen the window at the
 * size and place it had when it last closed, so a pop-out closed with its
 * section open would come back that tall with the section closed.
 * `preferInitialWindowPlacement` (Chrome and Edge 130+) opens it at the
 * size asked for, in the browser's default place; other browsers ignore it.
 */
export const POP_OUT_WINDOW_OPTIONS = { ...POP_OUT_SIZE, preferInitialWindowPlacement: true } as const

/** Which icon a pop-out button shows. Icons are hidden from screen readers: the button's name says what it does. */
export type PopOutIcon = 'play' | 'pause' | 'stop' | 'skip'

/** A pop-out button: what it does, its name and its icon. */
export interface PopOutButton {
  readonly action: TimerAction
  readonly label: string
  readonly icon: PopOutIcon
}

const ICONS: { readonly [A in TimerAction]: PopOutIcon } = {
  start: 'play',
  resume: 'play',
  pause: 'pause',
  stop: 'stop',
  skip: 'skip',
}

/** What the pop-out shows (D-117). */
export interface PopOutView {
  /** The discard question replaces the bar (D-74). */
  readonly asking: boolean
  /** The mode's colors: the accent for focus, the break green for breaks (D-33, D-70). */
  readonly tone: 'focus' | 'break'
  /** How far the ring has filled, 0 to 1: running time only, the same share as the main progress bar (D-32). */
  readonly ring: number
  /** The remaining time, as the main timer shows it ("24:13"). */
  readonly time: string
  /**
   * The mode in words, the same in every state: "Focus", "Short break" or
   * "Long break". It never says "paused": at 320 px that would wrap onto two
   * lines, and paused already shows as the play icon, the time standing
   * still and the button's name, "Resume" (D-117, refined in the PR #17
   * review).
   */
  readonly mode: string
  /** The round Start/Pause button in the ring: Start focus, Start break, Pause or Resume. */
  readonly primary: PopOutButton
  /**
   * The small icon button: Stop once a focus session has started, Skip break
   * during a break; null for a focus session not yet started, where a Stop
   * would do nothing (no button that does nothing is shown).
   */
  readonly secondary: PopOutButton | null
}

/** The share of the run done, kept between 0 and 1 for the ring. */
function ringShare(progress: number): number {
  if (!Number.isFinite(progress)) {
    return 0
  }
  return Math.min(1, Math.max(0, progress))
}

/**
 * What the pop-out shows with the timer as it is now and the pop-out's own
 * screen state (its discard question, D-74). The ring is the main progress
 * bar's share, which counts running time only, so it stands still while
 * paused (D-32).
 */
export function popOutView(
  view: Pick<TimerView, 'mode' | 'status' | 'elapsedSeconds' | 'plannedMinutes' | 'remainingSeconds' | 'progress'>,
  screen: ScreenState,
): PopOutView {
  const { primary, secondary } = timerControls(view)
  return {
    asking: currentScreen(screen, view).askingStop,
    tone: view.mode === 'focus' ? 'focus' : 'break',
    ring: ringShare(view.progress),
    time: formatClock(view.remainingSeconds),
    mode: modeName(view.mode),
    primary: { action: primary.action, label: primary.label, icon: ICONS[primary.action] },
    secondary: secondary.enabled ? { action: secondary.action, label: secondary.label, icon: ICONS[secondary.action] } : null,
  }
}

// --- The button on the Timer page (D-119) -----------------------------------

/** What decides whether the pop-out can be open in this tab. */
export interface PopOutTab {
  /** This tab runs the timer (D-81): it is loaded here. */
  readonly runsTimer: boolean
  /** This tab is out of date (D-95): it stepped aside for a newer version, or its database is newer than it can open. */
  readonly outOfDate: boolean
}

/** What the browser offers. */
export interface PopOutSupport {
  /** The Document Picture-in-Picture API is there (window.documentPictureInPicture). */
  readonly apiPresent: boolean
  /** The page is a secure context (HTTPS, or localhost during development). */
  readonly secureContext: boolean
}

/**
 * May the pop-out be open in this tab (D-120)? Only while it runs the
 * timer and isn't out of date: when another tab takes the timer (Use here)
 * or this one goes out of date, an open pop-out closes.
 */
export function popOutAllowed(tab: PopOutTab): boolean {
  return tab.runsTimer && !tab.outOfDate
}

/**
 * Do the pages show the pop-out button (D-119)? Only where the
 * window can open (the API, in a secure context: not Safari or phones), in
 * the tab running the timer, and not in an out-of-date tab.
 */
export function popOutButtonShown(tab: PopOutTab, support: PopOutSupport): boolean {
  return support.apiPresent && support.secureContext && popOutAllowed(tab)
}

/** The button's name and tooltip: "Pop out", or "Close the pop-out" while it is open (D-119, handoff 4.12). */
export function popOutButtonLabel(open: boolean): string {
  return open ? POP_OUT_WORDS.close : POP_OUT_WORDS.open
}

// --- Keys in the pop-out (D-120) ---------------------------------------------

export interface PopOutKeyContext {
  /** What has focus in the pop-out (shortcuts.ts's keyTargetOf). */
  readonly target: KeyTarget
  /** The pop-out's discard question is open (D-74). */
  readonly promptOpen: boolean
  /** The Keyboard shortcuts setting (D-115): it applies to the pop-out too. */
  readonly shortcutsOn: boolean
  readonly view: Pick<TimerView, 'mode' | 'status'>
}

/**
 * What a key press in the pop-out does (D-120): Space starts or pauses and S
 * stops or skips the break, with the main tab's guards (shortcutFor, D-75:
 * not in a field, not with Ctrl, Cmd or Alt, not on auto-repeat, Space on a
 * focused button left to the button) and off with the Keyboard shortcuts
 * setting (D-115). E and T do nothing there: the time and the tag are changed
 * in the main tab. Esc in the discard question keeps going (D-74).
 */
export function popOutShortcutFor(press: KeyPress, context: PopOutKeyContext): ShortcutResult {
  const result = shortcutFor(press, {
    target: context.target,
    editOpen: false,
    presetEditorOpen: false,
    tagPickerOpen: false,
    promptOpen: context.promptOpen,
    shortcutsOn: context.shortcutsOn,
    view: context.view,
  })
  const event = result.event
  if (event !== null && event.type !== 'act' && event.type !== 'keep_going') {
    // E (open_edit) and T (open_tag_picker): nothing here, and the key is left to the browser.
    return { event: null, preventDefault: false }
  }
  return result
}

// --- Focus in the pop-out (D-120, as D-77) -----------------------------------

/**
 * The next pop-out screen state after a press in the pop-out (its buttons,
 * its keys, its discard question), the timer command to run and where focus
 * goes. The same rules as the main tab (timerScreen.ts), except that every
 * step moves focus to the pop-out's Start/Pause (D-120): Start, Pause and
 * Resume too, since in the pop-out they are often pressed with Space from
 * elsewhere in the window. And Stop under 15 minutes asks first (`asks`),
 * with Keep going focused; Keep going returns focus to Stop. Discard is a
 * plain stop: it has asked, so there is no Undo.
 */
export function popOutStep(previous: ScreenState, event: Extract<ScreenEvent, { type: 'act' | 'keep_going' | 'discard' }>, view: ScreenTimer): ScreenStep {
  const result = screenStep(previous, event, view, { asks: true })
  if (result.command !== null && result.focus === null) {
    return { ...result, focus: 'primary' }
  }
  return result
}

/**
 * What changed the timer, for popOutFocusOnTimerChange: a switch made with
 * the pop-out's own preset switcher, or anything else that isn't a press on
 * the pop-out's timer buttons (a run reaching zero, a step or a chip in the
 * main tab).
 */
export type PopOutChangeSource = 'switcher' | 'elsewhere'

/**
 * Where focus goes in the pop-out when the timer changes without a press on
 * its timer buttons (a run reaching zero, or a step taken in the main tab):
 * to Start/Pause when a run ends or the mode changes, since the button that
 * had focus may be gone (Skip break after the break is skipped); to Stop when
 * the discard question closes because focused time reached 15:00 (D-74).
 *
 * A switch made with the pop-out's preset switcher leaves focus on the
 * switcher, even when it turns the break on offer from short to long or back
 * (D-121): on Windows the arrow keys change a closed select at each press, so
 * moving focus away would let a keyboard user move only one preset at a time.
 */
export function popOutFocusOnTimerChange(screen: ScreenState, before: ScreenTimer, after: ScreenTimer, source: PopOutChangeSource): FocusTarget | null {
  if (source === 'switcher') {
    return null
  }
  const target = focusOnTimerChange(screen, before, after)
  if (target === null && before.mode !== after.mode) {
    return 'primary'
  }
  return target
}

/**
 * Whether focus actually moves to `target` in the pop-out (D-120): only if
 * focus was in the pop-out, so a step taken in the main tab never pulls
 * focus into the pop-out. Keep going takes focus when the question opens,
 * which only a press in the pop-out does.
 */
export function popOutFocusToMove(target: FocusTarget | null, focusInPopOut: boolean): FocusTarget | null {
  if (target === 'keep_going') {
    return target
  }
  return focusInPopOut ? target : null
}

// --- Show more and Show less (D-118, D-121) -----------------------------------

/** The words of the expanded section (D-118, D-121). The Chime toggle's messages are SETTINGS_WORDS'. */
export const POP_OUT_SECTION_WORDS = {
  showMore: 'Show more',
  showLess: 'Show less',
  /** The preset switcher's name. */
  preset: 'Preset',
  /** The Chime toggle's name: the Settings page's Chime (D-114). */
  chime: SETTING_ROWS.chime.label,
  chimeOn: 'Chime on',
  chimeOff: 'Chime off',
  today: 'Today',
  /** The Stats page's own label (D-133). The streak's words are TIMER_STREAK_WORDS. */
  thisWeek: STATS_WORDS.thisWeek,
  sessionsToday: 'Sessions today',
  toLongBreak: 'To long break',
} as const

/** The ids that tie the section's controls to the words around them. */
export const POP_OUT_IDS = {
  section: 'popout-section',
  /** The greyed switcher's reason, its tooltip and description (D-121). */
  switcherReason: 'popout-switcher-reason',
  /** The greyed Chime toggle's reason, its tooltip and description. */
  chimeReason: 'popout-chime-reason',
  /** A failed Chime save's message, in the numbers row's place. */
  chimeMessage: 'popout-chime-message',
} as const

/** Show more or Show less: its name and tooltip, and which way its chevron points. */
export interface ExpandButtonView {
  readonly label: string
  readonly icon: 'chevron_down' | 'chevron_up'
}

/** The button in the bar's second slot (D-118): Show more while the section is closed, Show less while it is open. */
export function expandButton(expanded: boolean): ExpandButtonView {
  return expanded ? { label: POP_OUT_SECTION_WORDS.showLess, icon: 'chevron_up' } : { label: POP_OUT_SECTION_WORDS.showMore, icon: 'chevron_down' }
}

// --- How big the window is made (D-121) --------------------------------------

/** The heights Show more works out the window's size from, in CSS pixels, as measured with the section open. */
export interface PopOutHeights {
  /** The bar, or the discard question in its place. */
  readonly bar: number
  /** The open section. */
  readonly section: number
}

/**
 * The window's size as Logbook reads it, in CSS pixels: its outer width and
 * height (what resizeTo takes, frame included) and its inner height (what
 * the page has to draw in).
 */
export interface PopOutSize {
  readonly outerWidth: number
  readonly outerHeight: number
  readonly innerHeight: number
}

/** A size to resize the window to (resizeTo): outer width and height, in CSS pixels. */
export interface PopOutTarget {
  readonly width: number
  readonly height: number
}

/**
 * The home size Show more works from (D-121, refined in the PR #18 review):
 * the window's size with the section closed. It is read from the window
 * (`now`) when there is none yet, or when the window was dragged since
 * Logbook last resized it; otherwise the remembered one is kept, so a
 * browser that lands each resize a pixel or two off (Chrome on Windows)
 * never feeds that error into the next size.
 */
export function homeAtShowMore(home: PopOutSize | null, dragged: boolean, now: PopOutSize): PopOutSize {
  return home === null || dragged ? now : home
}

/**
 * How much Show more grows the window (D-121): only what the bar and the
 * section need beyond the home's inner height, rounded up so the section
 * fits; nothing if it is already big enough (dragged bigger, or Firefox's
 * taller window).
 */
export function showMoreGrowth(home: PopOutSize, heights: PopOutHeights): number {
  return Math.max(0, Math.ceil(heights.bar + heights.section - home.innerHeight))
}

/**
 * The size Show more resizes the window to (D-121): the home size, taller by
 * showMoreGrowth, and never a change added to the window's current size.
 * The width is the home's. Null when it needn't grow.
 */
export function showMoreTarget(home: PopOutSize, heights: PopOutHeights): PopOutTarget | null {
  const grow = showMoreGrowth(home, heights)
  return grow === 0 ? null : { width: home.outerWidth, height: home.outerHeight + grow }
}

/** What Show less does: the size to resize to (null for none) and the home size from then on. */
export interface ShowLessPlan {
  readonly target: PopOutTarget | null
  readonly home: PopOutSize
}

/**
 * What Show less does (D-121), from the home size, whether the window was
 * dragged while the section was open, its size `now` and what Show more
 * actually added (`added`, as measured: addedByShowMore).
 *
 * Not dragged: back to the home size, exactly; nothing if Show more added
 * nothing. Dragged: it gives back only what Show more added, from the size
 * you left it at, so your extra size stays; the result becomes the new
 * home. The width is the home's, or the dragged one.
 */
export function showLessPlan(home: PopOutSize, dragged: boolean, now: PopOutSize, added: number): ShowLessPlan {
  const back = Math.max(0, Math.round(added))
  if (!dragged) {
    return { target: back === 0 ? null : { width: home.outerWidth, height: home.outerHeight }, home }
  }
  const newHome: PopOutSize = { outerWidth: now.outerWidth, outerHeight: now.outerHeight - back, innerHeight: now.innerHeight - back }
  return { target: back === 0 ? null : { width: newHome.outerWidth, height: newHome.outerHeight }, home: newHome }
}

/**
 * What Show more actually added to the window's height, from its inner
 * height before the resize and as measured after it: no more than it asked
 * for (`asked`, showMoreGrowth; a size dragged meanwhile, or a browser's
 * pixel of landing error, isn't Show more's), and nothing if the browser
 * refused or shrank it.
 */
export function addedByShowMore(asked: number, before: number, after: number): number {
  return Math.min(Math.max(0, asked), Math.max(0, after - before))
}

// --- The preset switcher (D-121) -------------------------------------------

/** One preset in the switcher's list: the chip's label, in the chips' order (D-94). */
export interface PresetOption {
  readonly id: string
  readonly label: string
}

export interface PresetSwitcherView {
  /** Its name: "Preset". */
  readonly label: string
  readonly options: readonly PresetOption[]
  /** The selected preset's id: the select's value. */
  readonly selected: string
  /**
   * Why it is greyed out, the chips' reason (D-90), shown as its tooltip and
   * read as its description; null while presets can change.
   */
  readonly greyed: string | null
}

/** The switcher for the timer as it is now: the same presets, labels, order and reason as the chip row. */
export function presetSwitcherView(state: TimerState): PresetSwitcherView {
  const row = presetRow(state)
  return {
    label: POP_OUT_SECTION_WORDS.preset,
    options: row.chips.map((chip) => ({ id: chip.id, label: chip.label })),
    selected: row.chips.find((chip) => chip.selected)?.id ?? state.presetId,
    greyed: row.greyed,
  }
}

/**
 * What a change of the switcher does (D-121): the preset to switch to, as a
 * chip press would (presetStep's rules, D-90), or null: while presets can't
 * change, for the preset already selected, or for one no longer in use. When
 * it is null the select is put back to the selected preset.
 */
export function presetSwitcherChange(state: TimerState, chosenId: string): string | null {
  const { command } = presetStep(null, { type: 'chip', presetId: chosenId }, state)
  return command?.type === 'switch' ? command.presetId : null
}

/**
 * Runs a switch from the pop-out on the store, with the same store call as a
 * chip (D-90). Nothing is announced: the select reads out its own new value,
 * and keyboard focus stays on it, so the chips' "Deep work selected" isn't
 * made for it (D-121). Returns whether it was applied: the timer logic has
 * the last word (D-90).
 */
export function runPresetSwitch(store: Pick<TimerStore, 'switchPreset'>, presetId: string | null): boolean {
  return presetId !== null && store.switchPreset(presetId) === null
}

/** What is open in the main tab's Timer page that a switch from the pop-out closes. */
export interface MainTabOpen {
  readonly screen: ScreenState
  readonly editor: PresetEditor | null
}

/**
 * The main tab after a switch from the pop-out (D-121): its time edit
 * popover and its preset editor close without applying, as Use here closes
 * them (D-98), since what they were opened for has changed. Focus isn't
 * moved in the main tab: the press was in the pop-out.
 */
export function mainTabAfterPopOutSwitch(open: MainTabOpen): MainTabOpen {
  const screen = open.screen.edit === null ? open.screen : { ...open.screen, edit: null }
  return screen === open.screen && open.editor === null ? open : { screen, editor: null }
}

/**
 * Keys that would open or change a native select: the arrows (Alt+Down too),
 * Home, End, Page Up and Page Down, Enter, Space and F4. Letters and digits
 * jump to the option they start, and are checked apart.
 */
const SELECT_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Up', 'Down', 'Left', 'Right', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', ' ', 'Spacebar', 'F4'])

/**
 * Whether the greyed switcher keeps a key from the browser (D-121). A native
 * select ignores aria-disabled, so every key that would open or change it is
 * stopped: the arrows, Home, End, Page Up, Page Down, Enter, Space, Alt+Down,
 * F4, and a letter or digit typed to jump to a preset. Tab and Shift+Tab
 * still move on, and so does every other key (Esc, Ctrl or Cmd shortcuts).
 * Space is stopped here even with shortcuts off; with them on it still starts
 * or pauses (popOutShortcutFor), as on a greyed chip (D-99, D-115).
 */
export function greyedSwitcherStops(press: Pick<KeyPress, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean {
  if (SELECT_KEYS.has(press.key)) {
    return true
  }
  // One character typed: type-ahead would select the preset it starts.
  return [...press.key].length === 1 && !press.ctrlKey && !press.metaKey
}

// --- The Chime toggle (D-114, D-121) ----------------------------------------

/**
 * The Chime toggle's context: the Settings page's, from the session log
 * (settingsPageContext). The notification permission is only for the Settings
 * page's notifications row, which the pop-out doesn't show.
 */
function chimeContext(log: SettingsLog) {
  return settingsPageContext(log, 'unsupported')
}

export interface ChimeToggleView {
  /** "Chime". */
  readonly name: string
  /** aria-pressed: the value being saved, or the one in effect, as on the Settings page. */
  readonly pressed: boolean
  /** Settings can't be read: greyed out, still focusable, and a press does nothing (D-114). */
  readonly greyed: boolean
  /** "Chime on" or "Chime off", or while greyed, why it can't change. */
  readonly tooltip: string
  /** A failed save's message, in the numbers row's place until the next press, or null. */
  readonly problem: string | null
  /** Its aria-describedby: the reason while greyed, the message while it shows; else none. */
  readonly describedBy: string | null
}

/**
 * The Chime toggle (D-121): the Settings page's Chime switch (settingsPage.ts,
 * the same reducer), drawn as a speaker button. It flips at once and shows
 * the value being saved; presses are ignored while its save runs; a failed
 * save puts it back with SETTINGS_WORDS.saveFailed; while settings can't be
 * read it is greyed out with SETTINGS_WORDS.unreadable.
 */
export function chimeToggleView(page: SettingsPage, log: SettingsLog): ChimeToggleView {
  const context = chimeContext(log)
  const row = settingsPageView(page, context)
    .sections.flatMap((section) => section.rows)
    .find((candidate) => candidate.kind === 'switch' && candidate.name === 'chime')
  // Until the first read settles the page shows no rows: the value in effect, presses ignored.
  const pressed = row?.kind === 'switch' ? row.checked : context.inEffect.chime
  const greyed = row?.kind === 'switch' && row.greyed
  const problem = row?.kind === 'switch' ? row.problem : null
  let describedBy: string | null = null
  if (greyed) {
    describedBy = POP_OUT_IDS.chimeReason
  } else if (problem !== null) {
    describedBy = POP_OUT_IDS.chimeMessage
  }
  return {
    name: POP_OUT_SECTION_WORDS.chime,
    pressed,
    greyed,
    tooltip: greyed ? SETTINGS_WORDS.unreadable : pressed ? POP_OUT_SECTION_WORDS.chimeOn : POP_OUT_SECTION_WORDS.chimeOff,
    problem,
    describedBy,
  }
}

/** A press on the Chime toggle, or its save settling: the Settings page's events for the Chime row. */
export type ChimeEvent = { readonly type: 'toggle' } | { readonly type: 'saved'; readonly result: SettingChangeOutcome }

/** The Settings page's step for the Chime row (settingsPageStep): the same rules, the same save. */
export function chimeToggleStep(page: SettingsPage, event: ChimeEvent, log: SettingsLog): SettingsPageStep {
  const pageEvent = event.type === 'toggle' ? ({ type: 'toggle', name: 'chime' } as const) : ({ type: 'saved', name: 'chime', result: event.result } as const)
  return settingsPageStep(page, pageEvent, chimeContext(log))
}

// --- The numbers (D-82, D-121, D-133, D-137) ----------------------------------

export interface PopOutNumber {
  readonly key: 'today' | 'week' | 'streak' | 'sessions' | 'long_break'
  /** The streak's is "Streak · focus today" while it is at risk (D-131). */
  readonly label: string
  /** As shown: "1h 15m", "12 days", "3", "2 of 4". */
  readonly value: string
  /** The value is in the accent (focus time, a streak worth keeping); false: in primary text (To long break, a streak of 0). */
  readonly accent: boolean
  /** What screen readers hear, with its label: "Today, 1 hour 15 minutes". */
  readonly spoken: string
}

/** What the numbers are made from: the session log's numbers (null while unreadable) and the timer's dots. */
export interface PopOutNumbersSource {
  readonly todaySeconds: number | null
  readonly todaySessions: number | null
  readonly weekSeconds: number | null
  readonly streak: CurrentStreak | null
  readonly view: Pick<TimerView, 'mode' | 'dots' | 'longBreakAfter'>
}

function popOutTotal(key: PopOutNumber['key'], label: string, seconds: number): PopOutNumber {
  return { key, label, value: formatTotal(seconds), accent: true, spoken: `${label}, ${spokenTotal(seconds)}` }
}

function popOutCount(key: PopOutNumber['key'], label: string, value: string, accent: boolean): PopOutNumber {
  return { key, label, value, accent, spoken: `${label}, ${value}` }
}

function popOutStreak(streak: CurrentStreak): PopOutNumber {
  const { label, value, accent, atRiskWords, spoken } = timerStreakView(streak)
  return { key: 'streak', label: atRiskWords === null ? label : `${label} ${atRiskWords}`, value, accent, spoken }
}

/**
 * The section's numbers, in the order they fill its two rows of three
 * (D-133): Today and the streak (D-82, D-137), This week between them,
 * Sessions today, and To long break, the session dots as the card shows them (dotStates: "2 of 4", frozen during a break,
 * D-67). All but To long break are left out while saved sessions can't be
 * read (null), so it then takes the first spot. Each is read out with its
 * label, never announced.
 */
export function popOutNumbers(source: PopOutNumbersSource): readonly PopOutNumber[] {
  const numbers: PopOutNumber[] = []
  if (source.todaySeconds !== null) {
    numbers.push(popOutTotal('today', POP_OUT_SECTION_WORDS.today, source.todaySeconds))
  }
  if (source.weekSeconds !== null) {
    numbers.push(popOutTotal('week', POP_OUT_SECTION_WORDS.thisWeek, source.weekSeconds))
  }
  if (source.streak !== null) {
    numbers.push(popOutStreak(source.streak))
  }
  if (source.todaySessions !== null) {
    numbers.push(popOutCount('sessions', POP_OUT_SECTION_WORDS.sessionsToday, String(source.todaySessions), true))
  }
  const done = dotStates(source.view).filter((dot) => dot === 'done').length
  numbers.push(popOutCount('long_break', POP_OUT_SECTION_WORDS.toLongBreak, `${done} of ${source.view.longBreakAfter}`, false))
  return numbers
}

// --- The pop-out's status region (D-109, D-121) ------------------------------

/** What the pop-out's one status region reads out: the timer's announcements and the Chime toggle's messages, whichever came last. */
export interface PopOutSpoken extends Spoken {
  readonly timerCount: number
  readonly chimeCount: number
  readonly from: 'timer' | 'chime'
}

/**
 * The pop-out's status region takes both the timer's announcements and the
 * Chime toggle's failed-save message (D-121): the newest of the two, with a
 * count that goes up with each, so a message that repeats is read out again
 * (D-109). `previous` is null when the pop-out opens.
 */
export function popOutSpoken(previous: PopOutSpoken | null, timer: Spoken, chime: Spoken): PopOutSpoken {
  const count = timer.count + chime.count
  if (previous === null) {
    return { text: timer.text, count, timerCount: timer.count, chimeCount: chime.count, from: 'timer' }
  }
  let from = previous.from
  if (chime.count !== previous.chimeCount) {
    from = 'chime'
  } else if (timer.count !== previous.timerCount) {
    from = 'timer'
  }
  const text = from === 'chime' ? chime.text : timer.text
  if (text === previous.text && count === previous.count && from === previous.from) {
    return previous
  }
  return { text, count, timerCount: timer.count, chimeCount: chime.count, from }
}
