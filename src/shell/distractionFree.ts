/**
 * Distraction-free (handoff 4.9, spec 6.11; D-156, D-188): only the timer, from
 * any page. When it is on, what the icon says, what is read out, where
 * keyboard focus goes on the way in and out, and what Undo does meanwhile.
 *
 * Pure functions, so these rules are tested here and the shell stays thin
 * (D-69). Its keys are in shortcuts.ts, when its buttons fade in fading.ts, and
 * its menu in presetPanel.ts. It is kept in memory only, so a reload ends it.
 */

import type { TimerPagePhase } from '../storage/sessionLog.ts'
import type { CameBack } from './useMessage.ts'
import type { ShownPage } from './pages.ts'

export const DISTRACTION_FREE_WORDS = {
  /** The icon at the top right: outside, and once you are in. */
  enter: 'Distraction-free',
  leave: 'Show everything',
  /** The timer as a whole, for screen readers. */
  section: 'Current session',
  /** Read out after D or Esc. */
  on: 'Distraction-free on',
  off: 'Distraction-free off',
} as const

/**
 * Is there distraction-free at all? Only in the tab that has the timer, once
 * the saved one has been read, also while that tab is out of date (I1).
 */
export function hasDistractionFree(phase: TimerPagePhase): boolean {
  return phase === 'ready'
}

/**
 * The visit it was turned on in, or null while it is off. A visit is one entry
 * in the browser's history (its key), so every change of page ends it: Back,
 * Forward, or going to Today for its presets (I3).
 */
export type TurnedOnIn = string | null

/** It as it stands now: another page, or another tab taking the timer, ends it for good. */
export function stillOn(turnedOnIn: TurnedOnIn, visit: string, phase: TimerPagePhase): TurnedOnIn {
  return turnedOnIn === visit && hasDistractionFree(phase) ? turnedOnIn : null
}

/** The icon's name, and its tooltip, which has the key while there is one (P1). */
export function iconWords(on: boolean, shortcutsOn: boolean): { readonly name: string; readonly tooltip: string } {
  const name = on ? DISTRACTION_FREE_WORDS.leave : DISTRACTION_FREE_WORDS.enter
  return { name, tooltip: shortcutsOn ? `${name} (D)` : name }
}

/** What turned it on or off: D or Esc, the icon with a mouse or a finger, or the icon with Enter or Space. */
export type SwitchedBy = 'key' | 'pointer' | 'icon_key'

/** What is read out (P11). The icon says it by its own name, which changes under your focus or finger. */
export function spokenSwitch(on: boolean, by: SwitchedBy): string | null {
  if (by !== 'key') {
    return null
  }
  return on ? DISTRACTION_FREE_WORDS.on : DISTRACTION_FREE_WORDS.off
}

/** Where focus goes on the way in (P4): the timer as a whole, so Space starts and nothing shows a ring. The icon keeps it when a key pressed it there. */
export function focusGoingIn(by: SwitchedBy): 'section' | 'icon' {
  return by === 'icon_key' ? 'icon' : 'section'
}

/**
 * Where focus goes on the way back (P6): the icon, when a key pressed it
 * there; else what had it before, if that can take it again; else the main
 * button on Today and the title anywhere else.
 */
export function focusComingBack(by: SwitchedBy | 'ended', page: ShownPage['kind'], hadCanTakeIt: boolean): 'icon' | 'had' | 'primary' | 'title' {
  if (by === 'icon_key') {
    return 'icon'
  }
  if (hadCanTakeIt) {
    return 'had'
  }
  return page === 'today' ? 'primary' : 'title'
}

/**
 * Which page shows what an Undo brought back (D-152, D-177, D-186): Today for
 * a session that was stopped, and a tag's own page after its delete led to
 * Today. Null while the page stays: always in distraction-free, where neither
 * you nor the page behind it goes anywhere (U1, U2).
 */
export function pageAfterUndo(cameBack: CameBack, page: ShownPage['kind'], on: boolean): 'today' | 'tag' | null {
  if (on || cameBack === null) {
    return null
  }
  if (typeof cameBack === 'object') {
    return 'tag' in cameBack && page === 'today' ? 'tag' : null
  }
  return cameBack === 'preset' || page === 'today' ? null : 'today'
}
