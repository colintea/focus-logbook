/**
 * The one quiet line about trouble, on Today, History, a tag's page and
 * Settings (spec 6.7, 6.10; handoff 4.8, 4.13, 4.15; D-162, D-170, D-176,
 * D-185): what it says, its button,
 * and what the page asks before closing. One table decides, so there is never
 * more than one line: the first row that applies shows, and the first-visit
 * line and the streak reminder (aroundCard.ts) come after all of them. Pure
 * functions over the session log, so these rules are tested here and the page
 * only renders the result (D-69).
 *
 * The rows, first to last:
 *
 * 1. This tab has the timer and is out of date: reload, or, with something
 *    unsaved here, open a new tab and press Use here there.
 * 2. This tab can't see the sessions until it, or an older tab, is closed or
 *    reloaded (History and tag pages: on Today the card says it).
 * 3. A finished session waits to be saved.
 * 4. The timer isn't being saved.
 * 5. The sessions can't be read.
 * 6. The saved timer couldn't be restored (Today).
 * 7. The session ended by itself after an hour on pause (Today).
 * 8. Loading has taken more than half a second.
 *
 * Only the tab with the timer talks about saving, and about its timer. Any
 * other tab says only that sessions are loading or can't be loaded.
 *
 * Settings has a table of its own (settingsLine): only what stops its two
 * switches, and nothing about sessions or saving. They are outlines exactly
 * while it has a line, so this decides that too.
 */

import { statsPageLoading } from '../stats/statsPage.ts'
import { spokenTotal } from '../stats/today.ts'
import { isOutOfDate, type PauseEnd, savingTrouble, type SessionLogSnapshot, STORAGE_WORDS, type TimerPagePhase } from '../storage/sessionLog.ts'
import { TAB_WORDS } from '../tabs/tabCoordinator.ts'
import { SETTINGS_LINE_WORDS } from '../timer/settings.ts'
import type { ShownPage } from './pages.ts'

/** Loading says so only after this long, so a normal load never flashes a line (spec 6.10). */
export const LOADING_LINE_AFTER_MS = 500

/** What the line's button does: reloads this tab, opens the app in a new one, or tries again. */
export type TroubleAction = 'reload' | 'new_tab' | 'try_again'

export interface TroubleLine {
  readonly text: string
  /** Null for a line without a button. */
  readonly action: TroubleAction | null
}

/** The words on the button. */
export const ACTION_WORDS: { readonly [A in TroubleAction]: string } = {
  reload: TAB_WORDS.reloadTab,
  new_tab: STORAGE_WORDS.openNewTab,
  try_again: STORAGE_WORDS.tryAgain,
}

/** A line as it shows: its words, and those on its button, or null without one. */
export interface ShownLine {
  readonly words: string
  readonly button: string | null
}

/**
 * How a line shows. Once Reload tab was pressed in the tab with the timer,
 * the whole line says "Reloading", with no button: its next page takes a
 * moment to carry on (D-176). A tab without the timer just reloads.
 */
export function shownLine({ text, action }: TroubleLine, reloading: boolean): ShownLine {
  if (reloading && text === STORAGE_WORDS.carriesOn) {
    return { words: TAB_WORDS.reloading, button: null }
  }
  return { words: text, button: action === null ? null : ACTION_WORDS[action] }
}

/** What the lines read from the session log. */
export type TroubleLog = Pick<
  SessionLogSnapshot,
  'status' | 'tab' | 'sessions' | 'sessionsPending' | 'unsaved' | 'saveFailed' | 'restoreFailed' | 'pauseEnd' | 'unsavedHere' | 'trying'
>

/** What the line of Settings reads from it. */
export type SettingsLineLog = Pick<SessionLogSnapshot, 'status' | 'tab' | 'unsavedHere' | 'trying' | 'tryingSettings' | 'settings' | 'lastReadSettings' | 'settingsPending'>

/** What has been loading for more than half a second, counted from when it started, not from when a page opened. */
export interface SlowLoading {
  readonly timer: boolean
  readonly sessions: boolean
  readonly tags: boolean
}

export const NOTHING_SLOW: SlowLoading = { timer: false, sessions: false, tags: false }

/**
 * How the session that ended by itself was kept (spec 3.2, 6.10): "18 minutes
 * are saved.", "1 hour is saved.", or that it wasn't, under 15 minutes.
 * Minutes are rounded down, as every total is.
 */
export function pauseEndText({ focusedSeconds, saved }: PauseEnd): string {
  const ended = 'Your session ended after an hour on pause.'
  if (!saved) {
    return `${ended} It was under 15 minutes, so it isn't saved.`
  }
  // Never "1 minute": a session that counts has at least 15.
  return `${ended} ${spokenTotal(focusedSeconds)} ${Math.floor(focusedSeconds / 60) === 60 ? 'is' : 'are'} saved.`
}

/** Is the line that shows the one about the hour on pause? Then the timer doesn't say it too (timerSays.ts; D-190). */
export function isPauseEndLine({ pauseEnd }: Pick<TroubleLog, 'pauseEnd'>, shown: TroubleLine | null): boolean {
  return pauseEnd !== null && shown?.text === pauseEndText(pauseEnd)
}

const line = (text: string, action: TroubleAction | null = null): TroubleLine => ({ text, action })

/** The line of the tab with the timer once it is out of date (row 1): the same on every page that has a line (D-170, D-185). */
function timerTabLine({ unsavedHere }: Pick<TroubleLog, 'unsavedHere'>): TroubleLine {
  return unsavedHere ? line(STORAGE_WORDS.cantSaveHere, 'new_tab') : line(STORAGE_WORDS.carriesOn, 'reload')
}

/** The line of a page as things are now, or null for none. Settings has a table of its own (settingsLine), and "Nothing here" never has a line. */
export function troubleLine(log: TroubleLog, page: ShownPage['kind'], phase: TimerPagePhase, slow: SlowLoading): TroubleLine | null {
  if (page === 'waiting') {
    return slow.tags ? line(STORAGE_WORDS.loading) : null
  }
  if (page !== 'today' && page !== 'history' && page !== 'tag') {
    return null
  }
  const onToday = page === 'today'
  const hasTimer = phase === 'ready'
  if (isOutOfDate(log)) {
    if (hasTimer) {
      return timerTabLine(log)
    }
    return onToday ? null : line(STORAGE_WORDS.reloadToSee, 'reload')
  }
  if (phase === 'upgrading') {
    return onToday ? null : line(STORAGE_WORDS.closeOthers)
  }
  if (onToday && phase === 'loading') {
    return slow.timer ? line(STORAGE_WORDS.loading) : null
  }
  const trouble = hasTimer ? savingTrouble(log) : null
  if (hasTimer && log.trying !== null && (log.trying === 'saving' || trouble !== null)) {
    return line(STORAGE_WORDS.saving)
  }
  if (trouble !== null) {
    return line(trouble === 'session' ? STORAGE_WORDS.saveFailed : STORAGE_WORDS.notSaving, 'try_again')
  }
  const loading = statsPageLoading(log)
  const cantLoad = log.sessions === null && !loading
  if (log.trying === 'loading' || (log.trying !== null && cantLoad)) {
    return line(STORAGE_WORDS.loading)
  }
  if (cantLoad) {
    return line(STORAGE_WORDS.cantLoad, 'try_again')
  }
  if (onToday && hasTimer && log.restoreFailed) {
    return line(STORAGE_WORDS.restoreFailed)
  }
  if (onToday && hasTimer && log.pauseEnd !== null) {
    return line(pauseEndText(log.pauseEnd))
  }
  return loading && slow.sessions ? line(STORAGE_WORDS.loading) : null
}

/**
 * Do closing and reloading this tab ask first, in the browser's own words
 * (D-170)? Only while the timer runs here, this tab is out of date and
 * something here isn't saved: not after Use here has taken it, and not in any
 * other trouble.
 */
export function asksBeforeClosing(log: Pick<SessionLogSnapshot, 'status' | 'tab' | 'unsavedHere'>, phase: TimerPagePhase): boolean {
  return phase === 'ready' && isOutOfDate(log) && log.unsavedHere
}

// --- Settings ----------------------------------------------------------------

/**
 * Does Settings show only its title (D-185)? Until the settings have been read
 * once, and for half a second at most, so nothing flashes: a switch that was
 * turned off never shows as on first. `isLate`: they haven't been read in the
 * LOADING_LINE_AFTER_MS since the app started. That counts on after a read
 * that failed, so one that fails at once waits too.
 */
export function settingsWait({ lastReadSettings }: Pick<SettingsLineLog, 'lastReadSettings'>, isLate: boolean): boolean {
  return lastReadSettings === null && !isLate
}

/**
 * The line of Settings, or null for none (spec 6.7, D-185, D-187): why its two
 * switches can't be changed, the first that applies. While there is one, they
 * are outlines.
 *
 * Try again shows here only if the settings couldn't be read when it was
 * pressed, or can't be now, not when it was pressed on Today about something
 * else.
 */
export function settingsLine(log: SettingsLineLog, phase: TimerPagePhase, isLate: boolean): TroubleLine | null {
  if (settingsWait(log, isLate)) {
    return null
  }
  if (isOutOfDate(log)) {
    return phase === 'ready' ? timerTabLine(log) : line(SETTINGS_LINE_WORDS.reload, 'reload')
  }
  if (phase === 'upgrading') {
    return line(SETTINGS_LINE_WORDS.closeOthers)
  }
  const cantRead = log.settings === null
  if (log.tryingSettings || (cantRead && (log.settingsPending || log.trying !== null))) {
    return line(SETTINGS_LINE_WORDS.loading)
  }
  return cantRead ? line(SETTINGS_LINE_WORDS.cantRead, 'try_again') : null
}
